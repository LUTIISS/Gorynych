# Glossary

The words of the code, and what a person reads for them. The code has short words of its own, because the names that people read change.
Where the third column is empty nobody reads anything: say it in other words when you write a text. The whole of what people read is in
`web/src/text/ru.ts` and `web/src/text/en.ts`.

## A chat

| In the code | What it is | What a person reads |
| --- | --- | --- |
| account | One login of one program, kept in a folder of its own. `claude/own` is the one that the Mac had before | «Подписки», “Subscriptions” |
| provider | One of the three programs: `claude`, `codex`, `antigravity` | Claude, Codex, Antigravity |
| member | One account in one chat, with a conversation of its own in its program | «Участники», “Members” |
| round | A message of the person with all answers to it (`rounds.ts`) | |
| lane | One answer in a round. Several stand beside each other | |
| turn | One member at work on one message, from its beginning to an end that is `done`, `failed` or `stopped` | «Пишет», “Writing”; «Не закончил», “Did not finish” |
| event | Something that is stored in a chat for good. It has a number, `seq`, and everything is ordered by that | |
| rev | The number of a change of anything that is not an event: a chat, a member, a setting | |
| live | What a member says and does at this moment. It has no number yet, and is noted down every two seconds | «Думает», “Thinking” |
| push | What the core tells every open page. On a phone the same word means a notice, see `apps/server/src/push.rs` | |
| ask | A program wants a yes, a choice or a plan approved. It waits as long as it has to | «просит разрешения», “asks for permission” |
| need | What an ask is about, in one shape for all programs (`risk.rs`) | |
| act | What a command does, by its name: commit, push, merge, publish (`risk/acts.rs`) | |
| light | Of an ask: one may say yes to it from far away, without the chat (`is_light` in `risk.rs`) | |
| refusal | A no of the core for something beyond the boundaries. It stands in the chat and can be allowed after all, once or for good (`let_through` in `bounds.rs`) | «Один раз», “Just this once” |
| mode | How much an agent decides by itself: `ask`, `edits`, `auto`, `full`, `plan`, `program` | «Решает сам», “Decides on its own” |
| mind | A model and how hard it thinks, in one choice (`mind.rs`). What a program is told is its `mind` | «Модель и сколько думать», “Model and effort” |
| level | A stop on the scale of a model, as its program calls it: `low`, `xhigh`, `max`. The chosen one is the `effort` | «Low», “Extra high” |
| usual | What holds where nothing else was chosen: the setting `minds` for the person, `usual` of an account or a model for the program. Of a model that is so in new chats, because a conversation keeps its own | «Обычно», “Usually” |
| works | What the program says that it has really worked with | “Opus 5.6 · Max” at an answer |
| draft, begun | What was typed and not sent. `begun.rs` keeps it on the Mac | «Черновик», “Draft” |
| outbox | Messages on their way from a page to the Mac, also while there is no connection (`outbox.ts`, `send.ts`) | «Ждёт связи», “Waiting for a connection” |
| line | Messages that wait until somebody is free (`line.rs`). `held`: why it stands still. `given`: said into the running work | «Очередь», “Queue” |
| way | What stood after a message before the person went back: put aside and never thrown away (`ways.rs`) | «Варианты сообщения», “Versions of the message” |
| before, moment | How the files of a folder stood right before a message, and the way back to it (`before.rs`) | «Вернуть файлы», “Put files back” |
| branch | A chat of its own that begins with a part of another one. In `trees.rs` it is one of git | «Новый чат отсюда», “New chat from here” |
| recover, again | An answer broke off, and it is taken up (`ends.rs`, `recover`) | «Продолжить», “Continue” |
| seen, told | Of a chat: how far the person has read. Of a member: the last message it was given (`seen`), and how far its conversation knows the chat (`told`) | «Есть новое», “Something is new” |

## Several agents, and what they know

| In the code | What it is | What a person reads |
| --- | --- | --- |
| role, part | A few sentences that a member is told once: what it is responsible for (`roles.rs`) | «Роль», “Role” |
| sketch, wish | A part that nobody has kept yet, and the sentence that a model has written it from (`casting.rs`) | «Кто тебе нужен?», “Whom do you need?” |
| check | One member who looks at what the others have done. A setting of the chat | «Проверка», “Review” |
| relay | The word that goes from those who have worked to the one who checks, and back (`relay.rs`) | «вернул на доработку», “sent it back” |
| repeat | A message that the clock sends (`repeats.rs`) | «Расписание», “Schedule” |
| bounds, finish, never | Where the work of an agent ends by itself: the line (`finish`), and what it leaves alone (`never`) | «Границы», “Boundaries” |
| fence | What a program has to be told at its start so that it asks about what lies beyond | |
| context, source | A folder with calls, plans and notes that agents should know (`context.rs`) | «Контекст», “Context” |
| skill, slash | A text with instructions for an agent, called with `/` (`skills.rs`) | «Скиллы», “Skills” |
| library | All skills of all programs with every version of each (`library.rs`) | «Скиллы», “Skills” |
| note | A line of the app in a chat, `Body::Note`. In `notes.rs`: a file with notes of the person. `note!` writes into the log | |

## From above

| In the code | What it is | What a person reads |
| --- | --- | --- |
| brief | The overview of one chat, by the smallest model (`brief.rs`) | «Сводка», “Overview” |
| digest | The overview of a project, and the table that both lie in (`digest.rs`) | «Сводка проекта», “Project overview” |
| traces | What a chat has left behind, counted: commits, files, a pull request (`traces.rs`) | |
| news | What is worth telling the person, in words and with a sound (`apps/server/src/news.rs`). In `lib.rs` beside it `News` is what the service itself pushes | «Уведомления», “Notifications” |
| sent | What has become of a notice to a phone: when it went, and what the service has answered (`apps/server/src/sent.rs`) | «Прислать пробное», “Send a test” |
| health | Who works, how much it holds, what has broken (`health.rs`) | «Состояние», “Status” |
| there, mark | Another Gorynych whose chats stand in this one (`apps/server/src/there.rs`), and what its names begin with: `~m3k9~` (`marks.rs`) | «Другие Mac», “Other Macs” |
| here | Whether the person has just come back, and what has ended meanwhile (`here.rs`) | |
| chronicle, deed | What was done together, counted, as gingerbreads on a shelf (`chronicle.rs`) | «Летопись», “The Chronicle” |
| habit, reply, bubble | What the person says again and again, what is made of it, and how it stands over the field (`habits.rs`, `replies.rs`, `web/src/bubbles`) | «Быстрые ответы», “Quick replies” |
| board, card, column | Chats and tasks by how far they are (`web/src/board`, `boards.rs` for those of GitHub) | «Доска», “Board” |

## Files and folders

| In the code | What it is | What a person reads |
| --- | --- | --- |
| project | A folder in which agents work | «Проекты», “Projects” |
| ground | All folders that a project knows: its own, its working copies, those with context (`ground.rs`) | |
| tree | The files of a project beside the chats (`web/src/tree`). `trees.rs` is git | «Файлы», “Files” |
| worktree | A working copy of git with a branch of its own | «Рабочие копии», “Working copies” |
| paper, sight | A file that a chat speaks of, and what a page has to know before it shows it (`papers.rs`) | «Файлы чата», “Files of this chat” |
| made | Files that agents have made or changed in a chat (`made.rs`) | |
| drawer, lay | The program that draws a foreign file, and the one that lays out Office (`crates/draw`) | |
| session, bring | A conversation from a terminal, and taking many of them at once | «Из терминала», “From the terminal” |
| sorting, nook | Chats that belong to another project, and a thing of its own inside of a folder (`sorting.rs`) | «Разложить по проектам», “Sort into projects” |
| left | A program that an agent has started and that goes on without it (`left.rs`) | «оставил работать», “left it running” |
| server, resting | What runs for a project, out of a chat or out of a terminal, and what has run there (`servers.rs`) | «Серверы», “Servers” |
| container | One of Docker, made in the folder of a project or with a part of it inside (`containers.rs`) | «Контейнеры», “Containers” |
| reward, parcel | What comes with a deed to wear, and how it lies in the wardrobe before that (`web/src/chronicle/rewards.ts`) | «За дела», “For deeds” |
| copies | A copy of all chats once a day (`copies.rs`). `store/copy.rs` reads and writes one | «Копии», “Copies” |
| profile | What the person has set up, in one file for another Mac (`profile.rs`) | «Профиль», “Profile” |
| room | How much is left on the disk | «На диске этого Mac осталось», “left on the disk of this Mac” |

## From outside, and speech

| In the code | What it is | What a person reads |
| --- | --- | --- |
| device | A browser or a phone that was connected by a link | «Подключить устройство», “Connect a device” |
| door, visitor | Where a request came in, and who has sent it. The listener knows it, not the request | |
| fresh face | Face ID of a moment ago. From outside it is needed for whatever lets somebody in, and before an agent stops asking | |
| entrance | Getting in with a password, and with a yes on a device or a code beside it (`entrance.rs`) | «Вход без телефона», “Getting in without your phone” |
| book, run, rest | What is kept about it: the password, the codes, wrong ones in a row, and the time in which nobody gets an answer after that (`book.rs`) | |
| knock | Somebody outside has the right password, and the devices are asked about him (`knocks.rs`) | «Впустить новое устройство?», “Let in a new device?” |
| visit, guest | An hour at a computer of somebody else (`visits.rs`). In `mac.rs` `Guests` are other Macs, and in `helpers/tunnel` a guest is any line from outside | «Гость», “Guest” |
| letters | A link with a short name, to be typed | «Буквы или ссылка», “Letters or a link” |
| wish | What only the app can do and a page may ask for (`Wish`) | |
| outside | The public address of this Mac (`outside.rs`, `helpers/tunnel`) | «Доступ снаружи», “Access from anywhere” |
| near, home | The way through the network at home (`near.rs`, `helpers/tunnel/near`), and a network in which the person has allowed it | «В домашней сети», “In your home network” |
| believe, root, mark | That a device takes this Mac for what it says it is: the certificate it needs for that, and how that begins (`believe.rs`) | «Познакомь его с этим Mac», “Let it get to know this Mac” |
| relay, entrance, guest | In `helpers/tunnel`: a server of Tailscale that passes sealed bytes on, the one that a phone comes in by, and who is inside | |
| pause, miss, trial | A time in which nobody could come in, one that a phone has noticed, and the way tried by hand | «Проверить дорогу», “Try the way” |
| way | Here: the way of a phone to the Mac (`web/src/way`), and in `web/src/files/way.ts` the path of a file | «Почему нет связи с Mac», “Why there is no connection to the Mac” |
| ear, voice | The program that turns speech into text, and all around it | «Голосовой ввод», “Dictation” |

## The app and the look

| In the code | What it is | What a person reads |
| --- | --- | --- |
| sheet, desk | A window of the app, and all of them (`apps/mac/src`). In the tests a `Desk` is a core with data of its own | |
| keep, grip | Where the windows stood, and where one can take hold of them | |
| shelf | Three things: the folder with newer apps (`update.rs`), where a program finds skills (`library.rs`), the one with gingerbreads | |
| wardrobe | Where theme, companion and icon are tried on | «Гардероб», “Wardrobe” |
| palette | The colours of a theme, by name | «Палитра», “Palette” |
| companion, hero, pose | A figure at the field, how it is drawn, and what it does | «Спутник», “Companion” |
| mood | What a companion should show, read from the chats (`mood.ts`). On the desktop from all of them (`companion.rs`) | |
| slate | The small card on which one gives the companion on the desktop a task (`web/src/slate`) | «Что сделать?», “What should be done?” |
| balloon | What he says there (`balloon.rs`). Bubbles are the quick replies | |
| ink | A colour of a drawing, one for day and one for night | |

## Only in the code

| Word | What it is |
| --- | --- |
| stand-in | The program that plays all others in tests |
| scribe, actor | In the pretended Mac of the page: who writes a history, and a member that does something now |
| walk, place | A test that goes through all screens, and one of them |
| `word!`, `say!`, `note!` | A text in both languages, one with something filled in, a line for the log |
| `emit`, `keep_done` | Store and push what an agent did, and what the person did |
| hold | Whoever has it is alone with the data |
| step | In `store.rs` what leads from one version of the tables to the next. In `bounds.rs` a commit, a push, a pull request: each goes one further |
| lead | Whoever brings the work of several agents together, commits and releases |

If you need a new word: short, English, a thing that everybody knows, and not one that stands here already.
