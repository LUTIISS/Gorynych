//! Everything that is drawn on the desktop, as pictures in a folder, for whoever has changed something about it and wants to see it. No
//! window comes up: `GORYNYCH_PICTURES=/tmp/look cargo test -p gorynych-mac as_pictures -- --ignored`.

use std::fs::{self, File};
use std::path::PathBuf;
use std::time::{Duration, Instant};

use gorynych_server::companion::{Doing, Mood, Of};
use gorynych_server::news::{Can, Kind, News};
use objc2_app_kit::NSGraphicsContext;
use objc2_core_graphics::CGContext;
use objc2_foundation::{NSPoint, NSRect, NSSize};

use super::balloon::{Words, cross_on_a_sheet, on_a_sheet};
use super::drawings::Drawn;
use super::figure::tests::{pixels, sheet};
use super::figure::{FEET, Picture, SIZE};
use super::{goodbye, in_short, pictures, place, words};

/// So many pixels for a point, as on the display of a Mac.
const FINE: f64 = 2.0;
/// Some way into every movement.
const LATER: Duration = Duration::from_millis(560);

struct Folder(PathBuf);

impl Folder {
    fn keep(&self, name: &str, size: NSSize, draw: impl FnOnce(&CGContext)) {
        let (wide, high) = ((size.width * FINE).ceil() as usize, (size.height * FINE).ceil() as usize);
        let sheet = sheet(wide, high);
        CGContext::scale_ctm(Some(&sheet), FINE, FINE);
        let own = NSGraphicsContext::graphicsContextWithCGContext_flipped(&sheet, true);
        NSGraphicsContext::setCurrentContext(Some(&own));
        draw(&sheet);
        NSGraphicsContext::setCurrentContext(None);
        // A file wants the colours as they are before anything lies behind them.
        let whole = |part: u8, there: u8| (u32::from(part) * 255 / u32::from(there.max(1))).min(255) as u8;
        let all: Vec<u8> = pixels(&sheet, wide, high)
            .chunks(4)
            .flat_map(|pixel| {
                [whole(pixel[0], pixel[3]), whole(pixel[1], pixel[3]), whole(pixel[2], pixel[3]), pixel[3]]
            })
            .collect();
        let file = File::create(self.0.join(format!("{name}.png"))).unwrap();
        let mut file = png::Encoder::new(file, wide as u32, high as u32);
        file.set_color(png::ColorType::Rgba);
        file.set_depth(png::BitDepth::Eight);
        file.write_header().unwrap().write_image_data(&all).unwrap();
    }
}

fn picture(who: &Drawn, mood: Mood, listens: bool, night: bool, looks_left: bool) -> Picture {
    let names = pictures(mood, listens);
    let names: Vec<&str> = names.iter().map(String::as_str).collect();
    let since = Instant::now();
    let needed = matches!(mood, Mood::Needed(_));
    Picture { pieces: who.pose(&names), night, looks_left, since, busy: Some(since), still: false, needed }
}

fn news(title: &str, who: &str, text: &str, kind: Kind) -> News {
    let (title, who, text) = (title.into(), who.into(), text.into());
    News { name: "ask:1".into(), chat: "c".into(), title, who, text, can: Can::Open, kind, quiet: false, sound: None }
}

fn wants(tool: &str, whole: &str, light: bool) -> Words {
    let kind = Kind::Wants { tool: tool.into(), whole: whole.into(), light };
    words(&news("Порядок лимитов", "Codex просит разрешения", whole, kind))
}

/// While his slate is open.
const LISTENS: &str = "listens";

/// What he shows while he says it.
fn scenes() -> Vec<(&'static str, Mood, Option<Words>)> {
    let script = "cd web && pnpm install --frozen-lockfile\npnpm exec tsc --noEmit\n";
    let waits = Mood::Needed([None, Some(Doing::Waits), None]);
    let of = Of { id: "c".into(), title: "Сайт".into() };
    let edit = "web/src/lib/limits.ts\n\n- return all.toSorted(byName);\n+ return all.toSorted(bySoonest);";
    let no_name = "Порядок лимитов в списке аккаунтов и подписок на главном экране";
    let long = Kind::Wants { tool: "Команда".into(), whole: script.repeat(2), light: true };
    vec![
        ("ask", waits, Some(wants("Команда", "git push -u origin fix-limits", true))),
        ("ask-long", waits, Some(words(&news(no_name, "Codex просит разрешения", script, long)))),
        ("ask-cut", waits, Some(wants("Команда", &script.repeat(9), true))),
        ("ask-grave", waits, Some(wants("Команда", "git push --force origin main", false))),
        ("ask-edit", waits, Some(wants("Правка", edit, true))),
        (
            "question",
            Mood::Needed([Some(Doing::Waits), None, Some(Doing::Waits)]),
            Some(words(&news(
                "Корзина в шапке",
                "Claude спрашивает",
                "Показывать число товаров на значке, когда корзина пуста?",
                Kind::Asks,
            ))),
        ),
        ("ended", Mood::Ended, Some(words(&news("Корзина в шапке", "Все закончили", "", Kind::Ended)))),
        (
            "failed",
            waits,
            Some(words(&news(
                "Загрузка видео",
                "Antigravity: не получилось",
                "Лимит исчерпан. В очереди ждёт: 2",
                Kind::Failed,
            ))),
        ),
        ("short", Mood::Ended, in_short(&of, Mood::Ended)),
        ("works", Mood::Works([Some(Doing::Thinks), Some(Doing::Works), Some(Doing::Works)]), None),
        ("rests", Mood::Rests, None),
        (LISTENS, Mood::Rests, None),
    ]
}

#[test]
#[ignore = "writes pictures for somebody who wants to look at them"]
fn everything_on_the_desktop_as_pictures() {
    let folder = Folder(std::env::var_os("GORYNYCH_PICTURES").expect("GORYNYCH_PICTURES says where").into());
    fs::create_dir_all(&folder.0).unwrap();
    let gorynych = Drawn::read("gorynych").unwrap();
    let everybody: Vec<Drawn> = gorynych.everybody().map(|(who, _)| Drawn::read(who).unwrap()).collect();
    let moods = [Mood::Works([None; 3]), Mood::Needed([None; 3]), Mood::Ended, Mood::Spent, Mood::Sleeps, Mood::Rests];
    let looks = [("day", false), ("night", true)];
    for (light, night) in looks {
        let size = NSSize { width: SIZE.width * 7.0, height: SIZE.height * everybody.len() as f64 };
        folder.keep(&format!("everybody-{light}"), size, |sheet| {
            for (row, who) in everybody.iter().enumerate() {
                let all = moods.map(|mood| (mood, false)).into_iter().chain([(Mood::Rests, true)]);
                for (column, (mood, listens)) in all.enumerate() {
                    CGContext::save_g_state(Some(sheet));
                    CGContext::translate_ctm(Some(sheet), SIZE.width * column as f64, SIZE.height * row as f64);
                    let picture = picture(who, mood, listens, night, false);
                    picture.draw(sheet, picture.since + LATER);
                    CGContext::restore_g_state(Some(sheet));
                }
            }
        });
    }
    // On a display of no particular size, near its right lower corner, with the pointer on him and without.
    let free = NSRect { origin: NSPoint { x: 0.0, y: 0.0 }, size: NSSize { width: 900.0, height: 600.0 } };
    let feet = NSPoint { x: 780.0, y: 40.0 };
    for ((light, night), palette) in looks.into_iter().flat_map(|look| ["graphite", "sand"].map(|one| (look, one))) {
        let color = |name: &str| gorynych.token(palette, name, night);
        let all = scenes().into_iter().map(|(name, mood, says)| (name, Some(mood), says));
        let gone = ("goodbye", None, Some(goodbye(false, Some("alt+shift+Space"))));
        for (name, mood, says) in all.chain([gone]) {
            for near in [false, true] {
                let him = mood.map(|mood| picture(&gorynych, mood, name == LISTENS, night, true));
                let tall = him.as_ref().map_or(0.0, Picture::tall);
                let balloon = says.as_ref().map(|says| on_a_sheet(says, &color, near));
                let beside = balloon.as_ref().map(|(size, _)| place::beside(feet, tall, *size, free));
                // The sheet counts from above, the screen from below.
                let (left, top) = (free.size.width - 480.0, 350.0);
                let size = NSSize { width: free.size.width - left, height: top };
                folder.keep(&format!("{name}-{palette}-{light}{}", if near { "-near" } else { "" }), size, |sheet| {
                    let at = |x: f64, y: f64, draw: &dyn Fn()| {
                        CGContext::save_g_state(Some(sheet));
                        CGContext::translate_ctm(Some(sheet), x, y);
                        draw();
                        CGContext::restore_g_state(Some(sheet));
                    };
                    if let Some(him) = &him {
                        let (x, y) = (feet.x - FEET.x - left, top - feet.y - FEET.y);
                        at(x, y, &|| him.draw(sheet, him.since + LATER));
                        let (size, cross) = cross_on_a_sheet(&color);
                        let place = him.shoulder(size).origin;
                        if near {
                            at(x + place.x, y + place.y, &cross);
                        }
                    }
                    if let (Some((size, balloon)), Some(NSRect { origin, .. })) = (&balloon, beside) {
                        at(origin.x - left, top - origin.y - size.height, balloon);
                    }
                });
            }
        }
    }
}
