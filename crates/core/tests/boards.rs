//! The boards of a team: their columns, their cards, and a card that is put into another column.

mod common;
#[path = "common/github.rs"]
mod github;

use common::{Desk, member};
use gorynych_core::boards::{MayNotMove, NONE, TeamBoard};
use gorynych_core::model::LoginStep;
use gorynych_core::tasks::Over;
use serde_json::{Value, json};
use tokio::test;

fn written(kind: &str, number: u64, more: Value) -> Value {
    let mut task = github::written("studio/site", kind, number, more);
    task["updatedAt"] = format!("2026-12-{:02}T10:00:00Z", 1 + number % 28).into();
    task
}

fn address(kind: &str, number: u64) -> String {
    github::address("studio/site", kind, number)
}

fn to(login: &str) -> Value {
    json!({ "nodes": [{ "login": login }] })
}

fn item(id: &str, option: Value, kind: &str, number: u64) -> Value {
    json!({ "id": id, "option": option, "url": address(kind, number) })
}

/// A team with one board: four columns, the last one hidden behind the filter of its view, because it only has what is over.
fn team() -> Value {
    json!({
        "login": "me",
        "repositories": { "studio/site": {
            "issues": [
                written("issues", 1, json!({ "assignees": to("me") })),
                written("issues", 2, json!({ "assignees": to("masha") })),
                written("issues", 3, json!({ "assignees": to("me") })),
                written("issues", 4, json!({ "assignees": to("me"), "state": "CLOSED" })),
                written("issues", 5, json!({ "assignees": to("me") })),
                written("issues", 6, json!({ "assignees": to("me"), "state": "CLOSED" })),
                written("issues", 7, json!({ "assignees": to("me"), "closedByPullRequestsReferences": { "nodes": [{ "number": 21 }] } })),
            ],
            "pulls": [
                written("pull", 20, json!({ "author": { "login": "me" } })),
                written("pull", 21, json!({ "reviewers": ["me"] })),
                written("pull", 22, json!({ "author": { "login": "me" }, "isDraft": true })),
                written("pull", 23, json!({ "author": { "login": "me" }, "state": "MERGED" })),
            ],
        } },
        "boards": { "PVT_1": {
            "title": "Сайт", "filter": "is:open",
            "options": [["a1", "Backlog", "GRAY"], ["b2", "In progress", "YELLOW"], ["c3", "In review", "PURPLE"], ["d4", "Done", "GREEN"]],
            "items": [
                item("i3", json!("b2"), "issues", 3),
                json!({ "id": "note", "option": "a1", "note": "Спросить студию про шрифт" }),
                item("i2", json!("b2"), "issues", 2),
                item("i1", json!("b2"), "issues", 1),
                item("i20", json!("c3"), "pull", 20),
                item("i21", Value::Null, "pull", 21),
                item("i4", json!("d4"), "issues", 4),
            ],
        } },
    })
}

/// The names of the columns, each with what stands in it.
fn seen(board: &TeamBoard) -> Vec<(String, Vec<String>)> {
    let words = |id: Option<&str>| -> Vec<String> {
        let here = board.cards.iter().filter(|card| card.column.as_deref() == id);
        here.map(|card| {
            card.task.as_ref().map_or(card.note.clone().unwrap_or_default(), |task| format!("#{}", task.number))
        })
        .collect()
    };
    let named = board.columns.iter().map(|column| (column.name.clone(), words(Some(&column.id))));
    [("-".to_owned(), words(None))].into_iter().chain(named).collect()
}

fn as_seen(expected: &[(&str, &[&str])]) -> Vec<(String, Vec<String>)> {
    expected
        .iter()
        .map(|(name, cards)| ((*name).to_owned(), cards.iter().map(|card| (*card).to_owned()).collect()))
        .collect()
}

#[test(flavor = "multi_thread")]
async fn a_board_is_the_one_of_the_team_with_its_columns_and_its_order() {
    let desk = Desk::new().await;
    desk.github(&team());
    let mine = desk.core.team_board("PVT_1", "", false, false).await.unwrap();
    let expected: &[(&str, &[&str])] =
        &[("-", &["#21"]), ("Backlog", &[]), ("In progress", &["#3", "#1"]), ("In review", &["#20"]), ("Done", &[])];
    assert_eq!(seen(&mine), as_seen(expected), "also what is not assigned: an own pull request and a wanted review");
    assert_eq!((mine.title.as_str(), mine.more, mine.columns[1].color.as_deref()), ("Сайт", 0, Some("yellow")));

    let all = desk.core.team_board("PVT_1", "", true, false).await.unwrap();
    let expected: &[(&str, &[&str])] = &[
        ("-", &["#21"]),
        ("Backlog", &["Спросить студию про шрифт"]),
        ("In progress", &["#3", "#2", "#1"]),
        ("In review", &["#20"]),
        ("Done", &[]),
    ];
    assert_eq!(seen(&all), as_seen(expected), "the first board of the team hides what is over, and so it is here");

    // Its frame is known, and what was asked a moment ago as well: my tasks, the frame, and the cards.
    desk.core.team_board("PVT_1", "", false, false).await.unwrap();
    assert_eq!(desk.questions(), 3);
    let gone = desk.core.team_board("PVT_9", "", false, false).await.unwrap_err().to_string();
    assert_eq!(gone, "Этой доски больше нет, или она тебе не видна");
}

#[test(flavor = "multi_thread")]
async fn every_view_of_the_team_lets_through_what_it_does_there() {
    let desk = Desk::new().await;
    let mut world = team();
    let site = &mut world["repositories"]["studio/site"];
    // One of the person, one of somebody else, and a pull request that the person has opened.
    for (list, place) in [("issues", 0), ("issues", 1), ("pulls", 0)] {
        site[list][place]["labels"] = json!({ "nodes": [{ "name": "вид" }] });
    }
    world["boards"]["PVT_1"]["views"] = json!([["PVTV_1", "Всё", null], ["PVTV_2", "Дизайн", "label:вид"]]);
    desk.github(&world);
    let first = desk.core.team_board("PVT_1", "", false, false).await.unwrap();
    let names = |board: &TeamBoard| board.views.iter().map(|one| one.name.clone()).collect::<Vec<_>>();
    assert_eq!((first.view.as_str(), names(&first)), ("PVTV_1", vec!["Всё".to_owned(), "Дизайн".into()]));
    let mine: &[(&str, &[&str])] = &[
        ("-", &["#21"]),
        ("Backlog", &[]),
        ("In progress", &["#3", "#1"]),
        ("In review", &["#20"]),
        ("Done", &["#4"]),
    ];
    assert_eq!(seen(&first), as_seen(mine), "without a filter also what is over");

    let design = desk.core.team_board("PVT_1", "PVTV_2", false, false).await.unwrap();
    let mine: &[(&str, &[&str])] =
        &[("-", &[]), ("Backlog", &[]), ("In progress", &["#1"]), ("In review", &["#20"]), ("Done", &[])];
    assert_eq!(
        seen(&design),
        as_seen(mine),
        "of the person, also what is not assigned to them, and nothing the filter hides"
    );
    let asked = desk.questions();
    let all = desk.core.team_board("PVT_1", "PVTV_2", true, false).await.unwrap();
    let everybody: &[(&str, &[&str])] =
        &[("-", &[]), ("Backlog", &[]), ("In progress", &["#2", "#1"]), ("In review", &["#20"]), ("Done", &[])];
    assert_eq!((seen(&all), desk.questions()), (as_seen(everybody), asked), "it has come with the answer before");

    desk.core.move_card("PVT_1", "PVTV_2", "i1", Some("c3")).await.unwrap();
    assert_eq!(desk.world()["boards"]["PVT_1"]["items"][3]["option"], "c3");
    let gone = desk.core.team_board("PVT_1", "PVTV_9", false, false).await.unwrap();
    assert_eq!(gone.view, "PVTV_1", "a view that the team has taken away leads to the first one");
}

#[test(flavor = "multi_thread")]
async fn a_card_shows_the_chats_about_its_task() {
    let desk = Desk::new().await;
    desk.github(&team());
    let words = format!("Возьми задачу #3\n{}", address("issues", 3));
    let chat = desk.core.create_chat(&desk.project, &[member("claude/own")], Some(words.as_str())).unwrap();
    let board = desk.core.team_board("PVT_1", "", false, false).await.unwrap();
    let chats = |id: &str| board.cards.iter().find(|card| card.id == id).unwrap().task.as_ref().unwrap().chats.clone();
    assert_eq!((chats("i3"), chats("i1")), (vec![chat.id], vec![]));
}

#[test(flavor = "multi_thread")]
async fn what_stands_on_no_board_is_shown_by_what_is_known_about_it() {
    let desk = Desk::new().await;
    desk.github(&team());
    let rest = desk.core.team_board(NONE, "", false, false).await.unwrap();
    let expected: &[(&str, &[&str])] =
        &[("-", &[]), ("Открыты", &["#22", "#5"]), ("На проверке", &["#7"]), ("Влиты", &["#23"]), ("Закрыты", &["#6"])];
    assert_eq!(seen(&rest), as_seen(expected));
    let over = |number| {
        rest.cards.iter().find_map(|card| card.task.as_ref().filter(|task| task.number == number)).unwrap().over
    };
    assert_eq!([5, 23, 6].map(over), [None, Some(Over::Merged), Some(Over::Closed)]);
}

#[test(flavor = "multi_thread")]
async fn a_card_is_put_into_another_column_where_the_whole_team_sees_it() {
    let desk = Desk::new().await;
    desk.github(&team());
    desk.core.team_board("PVT_1", "", false, false).await.unwrap();
    desk.core.move_card("PVT_1", "", "i3", Some("c3")).await.unwrap();
    assert_eq!(desk.world()["boards"]["PVT_1"]["items"][0]["option"], "c3");
    let after = desk.core.team_board("PVT_1", "", false, false).await.unwrap();
    let expected: &[(&str, &[&str])] =
        &[("-", &["#21"]), ("Backlog", &[]), ("In progress", &["#1"]), ("In review", &["#3", "#20"]), ("Done", &[])];
    assert_eq!(seen(&after), as_seen(expected), "asked again at once, and not only a minute later");
    let mine = desk.core.my_tasks(false).await.unwrap();
    let stand = &mine.tasks.iter().find(|task| task.number == 3).unwrap().stands[0];
    assert_eq!((stand.column.as_deref(), stand.card.as_str()), (Some("In review"), "i3"), "beside the task as well");
    desk.core.move_card("PVT_1", "", "i3", None).await.unwrap();
    assert_eq!(desk.world()["boards"]["PVT_1"]["items"][0]["option"], Value::Null);

    // The line breaks before GitHub can say that it is done.
    let with_trouble = |trouble: Value| {
        let mut world = desk.world();
        world["trouble"] = trouble;
        desk.github(&world);
    };
    assert_ne!(seen(&desk.core.team_board("PVT_1", "", false, false).await.unwrap()), as_seen(expected));
    with_trouble("lost".into());
    desk.core.move_card("PVT_1", "", "i3", Some("c3")).await.unwrap_err();
    with_trouble(Value::Null);
    let after = desk.core.team_board("PVT_1", "", false, false).await.unwrap();
    assert_eq!(
        seen(&after),
        as_seen(expected),
        "the team sees it there, and here it stood in the old column for minutes"
    );

    // Whatever does not fit is not even asked.
    let before = (desk.world(), desk.questions());
    for (board, card, column) in [("PVT_1", "i3", "zz"), ("PVT_1", "i3\") { id } }", "c3"), ("PVT_1\"", "i3", "c3")] {
        desk.core.move_card(board, "", card, Some(column)).await.unwrap_err();
    }
    assert_eq!(desk.world(), before.0);
    assert!(desk.questions() <= before.1 + 1, "only for the tasks of the person");
}

#[test(flavor = "multi_thread")]
async fn whoever_may_only_read_boards_gets_the_right_to_move_cards_with_a_code() {
    let mut desk = Desk::new().await;
    let mut world = team();
    world["mayMove"] = false.into();
    desk.github(&world);
    let refused = desk.core.move_card("PVT_1", "", "i3", Some("c3")).await.unwrap_err();
    assert_eq!(refused.to_string(), "У программы gh нет права менять доски");
    assert!(refused.is::<MayNotMove>(), "so that the page can offer the way out");
    assert_eq!(desk.world()["boards"]["PVT_1"]["items"][0]["option"], "b2", "it stays where it was");

    desk.core.start_task_login(true).unwrap();
    desk.sign_in_is(LoginStep::ShowCode).await;
    assert_eq!(desk.signing(), "auth refresh --hostname github.com --scopes project --clipboard=false");
    desk.say_to_gh("typed");
    desk.sign_in_is(LoginStep::Done).await;
    desk.core.move_card("PVT_1", "", "i3", Some("c3")).await.unwrap();
    assert_eq!(desk.world()["boards"]["PVT_1"]["items"][0]["option"], "c3");
}

#[test(flavor = "multi_thread")]
async fn of_a_very_long_board_it_is_said_how_much_is_missing() {
    let desk = Desk::new().await;
    let mut world = team();
    let notes: Vec<Value> =
        (0..420).map(|n| json!({ "id": format!("n{n}"), "option": "a1", "note": format!("Заметка {n}") })).collect();
    world["boards"]["PVT_1"]["items"] = notes.into();
    desk.github(&world);
    let board = desk.core.team_board("PVT_1", "", true, false).await.unwrap();
    assert_eq!((board.cards.len(), board.more), (300, 120));
    assert_eq!(
        (board.cards[0].note.as_deref(), board.cards[299].note.as_deref()),
        (Some("Заметка 0"), Some("Заметка 299"))
    );
}
