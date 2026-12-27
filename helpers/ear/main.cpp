// Turns speech into text. Reading the model takes longer than writing down a sentence, so this program keeps it in memory
// and waits for the next one.
//
//   gorynych-ear <a Whisper model> <a Silero model>
//
// It reads one question a line and answers each with one line, in their order, both as JSON. Sound is 16 000 samples a second
// of 16 bits, one channel, as base64.
//
//   {"listen":"a","sound":"…"}            {"speech":[0.012,0.981]}
//       How likely somebody speaks, for every 512 samples. Sound under the same name goes on where the last one ended.
//   {"forget":"a"}                        {}
//   {"write":"ru","half":true,"likely":{"ru":500,"en":10},"words":"Gorynych","sound":"…"}
//                                         {"language":"ru","said":[[0.0,2.4," Hello."]],"sure":0.93}
//       What was said, a sentence or a few at a time, with the seconds from which and to which, roughly. With "auto" the
//       language is found out, and those that are `likely` need so many times less to be believed. It matters: words that were
//       taken for another language are not written down, they are translated into it. `words` are names to expect, and what was
//       said before. Whisper looks at half a minute, however short the sound is. With `half` it looks at fifteen seconds, in
//       half the time, and hears as well as before, only that it sometimes adds a sentence that nobody has said
//       (`crates/core/src/dictation.rs`). The sound has to be shorter than thirteen seconds then.
//       With `glance` it looks only to show something while somebody goes on speaking: at fifteen seconds as well, and with one guess
//       instead of five. `sure` is how likely the words are, from 0 to 1.
//
// {"ready":true} comes by itself, once nobody has to wait for the model and the graphics card any more. The program ends the
// moment its input closes, whatever it is doing, so it never outlives the app. When something fails it ends as well, and the
// last line of its errors says why: a graphics card that has failed once does not come back by itself.

#include "json.hpp"
#include "whisper.h"

#include <unistd.h>

#include <algorithm>
#include <cmath>
#include <condition_variable>
#include <cstdint>
#include <iostream>
#include <map>
#include <mutex>
#include <queue>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

using nlohmann::json;

namespace {

constexpr int RATE = 16000;
/// The graphics card does the work. These only prepare it and choose between words.
constexpr int THREADS = 4;
/// Fifteen seconds, in steps of twenty milliseconds. With ten it adds something to every second sentence.
constexpr int HALF = 768;
/// What has been asked and is not answered yet.
class Questions {
  public:
    void add(std::string line) {
        {
            std::lock_guard<std::mutex> hold(lock);
            waiting.push(std::move(line));
        }
        come.notify_one();
    }

    bool is_empty() {
        std::lock_guard<std::mutex> hold(lock);
        return waiting.empty();
    }

    std::string next() {
        std::unique_lock<std::mutex> hold(lock);
        come.wait(hold, [this] { return !waiting.empty(); });
        std::string line = std::move(waiting.front());
        waiting.pop();
        return line;
    }

  private:
    std::mutex lock;
    std::condition_variable come;
    std::queue<std::string> waiting;
};

void say(const json & message) {
    // The end of a sound may cut a letter in half. That half is left out.
    std::cout << message.dump(-1, ' ', false, json::error_handler_t::ignore) << std::endl;
}

std::vector<float> samples_of(const std::string & base64) {
    static const std::vector<int> values = [] {
        std::vector<int> values(256, -1);
        const std::string letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        for (size_t value = 0; value < letters.size(); value++) {
            values[(unsigned char) letters[value]] = (int) value;
        }
        return values;
    }();
    std::vector<uint8_t> bytes;
    bytes.reserve(base64.size() / 4 * 3);
    uint32_t bits = 0;
    int count = 0;
    for (const unsigned char letter : base64) {
        if (values[letter] < 0) {
            break;
        }
        bits = bits << 6 | (uint32_t) values[letter];
        count += 6;
        if (count >= 8) {
            count -= 8;
            bytes.push_back((uint8_t) (bits >> count));
        }
    }
    std::vector<float> samples(bytes.size() / 2);
    for (size_t at = 0; at < samples.size(); at++) {
        samples[at] = (float) (int16_t) (bytes[2 * at] | bytes[2 * at + 1] << 8) / 32768.0f;
    }
    return samples;
}

/// Tells speech from other sounds. Each name has a memory of its own.
class Listener {
  public:
    explicit Listener(std::string model) : model(std::move(model)) {}

    json listen(const std::string & name, const std::vector<float> & samples) {
        whisper_vad_context *& ear = ears[name];
        if (!ear) {
            whisper_vad_context_params params = whisper_vad_default_context_params();
            // The model is so small that several threads would only wait for each other.
            params.n_threads = 1;
            ear = whisper_vad_init_from_file_with_params(model.c_str(), params);
        }
        if (!ear || !whisper_vad_detect_speech_no_reset(ear, samples.data(), (int) samples.size())) {
            throw std::runtime_error("the model that finds speech does not work");
        }
        json odds = json::array();
        for (int at = 0; at < whisper_vad_n_probs(ear); at++) {
            odds.push_back(std::round(whisper_vad_probs(ear)[at] * 1000.0) / 1000.0);
        }
        return odds;
    }

    void forget(const std::string & name) {
        const auto known = ears.find(name);
        if (known != ears.end()) {
            whisper_vad_free(known->second);
            ears.erase(known);
        }
    }

  private:
    std::string model;
    std::map<std::string, whisper_vad_context *> ears;
};

/// Which language the sound is in that the model has just been given. Out of a single word any of a hundred can be heard.
std::string language_of(whisper_context * whisper, const json & likely) {
    std::vector<float> odds(whisper_lang_max_id() + 1);
    if (whisper_lang_auto_detect(whisper, 0, THREADS, odds.data()) < 0) {
        throw std::runtime_error("the language was not found out");
    }
    for (const auto & [language, times] : likely.items()) {
        const int known = whisper_lang_id(language.c_str());
        if (known >= 0) {
            odds[known] *= times.get<float>();
        }
    }
    return whisper_lang_str((int) (std::max_element(odds.begin(), odds.end()) - odds.begin()));
}

/// The sound is there already.
void look(whisper_context * whisper, const whisper_full_params & params) {
    if (whisper_full(whisper, params, nullptr, 0) != 0) {
        throw std::runtime_error("the model does not work");
    }
}

/// How closely it looks.
enum class Look { WHOLE, HALF, GLANCE };

json write(whisper_context * whisper, const std::vector<float> & samples, std::string language, Look how, const json & likely,
           const std::string & words) {
    if (whisper_pcm_to_mel(whisper, samples.data(), (int) samples.size(), THREADS) != 0) {
        throw std::runtime_error("the sound cannot be read");
    }
    whisper_full_params params =
        whisper_full_default_params(how == Look::GLANCE ? WHISPER_SAMPLING_GREEDY : WHISPER_SAMPLING_BEAM_SEARCH);
    params.beam_search.beam_size = 5;
    if (how == Look::GLANCE) {
        params.greedy.best_of = 1;
        // What it is not sure of it would say once more, and once more.
        params.temperature_inc = 0.0f;
    }
    params.n_threads = THREADS;
    params.audio_ctx = how == Look::WHOLE ? 0 : HALF;
    if (language == "auto") {
        // This looks at the sound, and the two after it need not do it again.
        params.detect_language = true;
        look(whisper, params);
        params.detect_language = false;
        language = language_of(whisper, likely);
    }
    params.language = language.c_str();
    params.initial_prompt = words.c_str();
    params.no_context = true;
    params.print_progress = false;
    params.print_timestamps = false;
    // Whisper looks at half a minute at once. When that is enough, it need not look at the silence after the last word again.
    const bool is_one_look = samples.size() <= 30 * RATE;
    params.single_segment = is_one_look;
    look(whisper, params);

    json said = json::array();
    std::string sentence;
    double from = 0;
    double sure = 0;
    int words_there = 0;
    const auto end_at = [&](double to) {
        if (!sentence.empty()) {
            said.push_back(json::array({from, to, sentence}));
        }
        sentence.clear();
        from = to;
    };
    for (int segment = 0; segment < whisper_full_n_segments(whisper); segment++) {
        for (int at = 0; at < whisper_full_n_tokens(whisper, segment); at++) {
            const whisper_token token = whisper_full_get_token_id(whisper, segment, at);
            if (token < whisper_token_eot(whisper)) {
                sentence += whisper_token_to_str(whisper, token);
                sure += whisper_full_get_token_p(whisper, segment, at);
                words_there++;
            } else if (token >= whisper_token_beg(whisper) && is_one_look) {
                // Among the words are times, in fiftieths of a second from the beginning of the look.
                end_at((token - whisper_token_beg(whisper)) / 50.0);
            }
        }
    }
    end_at((double) samples.size() / RATE);
    return {{"language", language}, {"said", said}, {"sure", words_there > 0 ? std::round(sure / words_there * 100.0) / 100.0 : 0.0}};
}

}  // namespace

int main(int argc, char ** argv) {
    if (argc != 3) {
        std::cerr << "usage: gorynych-ear <a Whisper model> <a Silero model>" << std::endl;
        return 2;
    }
    std::ios::sync_with_stdio(false);
    whisper_log_set(
        [](ggml_log_level level, const char * message, void *) {
            if (level == GGML_LOG_LEVEL_ERROR) {
                std::cerr << message << std::flush;
            }
        },
        nullptr);

    Questions questions;
    std::thread([&questions] {
        for (std::string line; std::getline(std::cin, line);) {
            questions.add(std::move(line));
        }
        _exit(0);
    }).detach();

    whisper_context * whisper = whisper_init_from_file_with_params(argv[1], whisper_context_default_params());
    if (!whisper) {
        std::cerr << "the model cannot be loaded" << std::endl;
        _exit(1);
    }
    Listener listener(argv[2]);
    bool is_ready = false;
    try {
        while (true) {
            // macOS compiles what the graphics card has to do before its first use. Better now than after the first sentence.
            if (!is_ready && questions.is_empty()) {
                write(whisper, std::vector<float>(RATE), "en", Look::WHOLE, {}, "");
                say({{"ready", true}});
                is_ready = true;
            }
            const json question = json::parse(questions.next());
            if (question.contains("listen")) {
                say({{"speech", listener.listen(question["listen"], samples_of(question.at("sound")))}});
            } else if (question.contains("forget")) {
                listener.forget(question["forget"]);
                say(json::object());
            } else {
                const Look how = question.value("glance", false) ? Look::GLANCE : question.value("half", false) ? Look::HALF : Look::WHOLE;
                say(write(whisper, samples_of(question.at("sound")), question.at("write"), how, question.value("likely", json::array()),
                          question.value("words", "")));
            }
        }
    } catch (const std::exception & problem) {
        std::cerr << problem.what() << std::endl;
        _exit(1);
    }
}
