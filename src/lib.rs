mod i18n;
mod policy;
use i18n::{LANGUAGES, Text, lookup};
use velacord::plugin::settings::{Choice, Select};

use policy::{Cooldowns, DEFAULT_SECONDS};
use std::cell::RefCell;
use velacord::plugin::{
    audio::{Sound, play},
    gateway::{Filter, Payload, Subscription, subscribe},
    host::{current_user, now},
    log::{Level, write},
    settings::{Kind, Spec, SwitchSpec, Value, define, get},
    stores::{Cell, sql},
    system::window_focused,
    ui::{PictureShape, current_place, notify, notify_picture},
};
use velacord_sdk::Event;
use velacord_sdk::tone::{Note, melody};

const TYPING: u32 = 1;
const LOOKUP: &str = include_str!("lookup.sql");

thread_local! {
    static HOOK: RefCell<Option<Subscription>> = const { RefCell::new(None) };
    static LAST: RefCell<Cooldowns> = RefCell::default();
}

fn language() -> &'static Text {
    match get("language") {
        Value::Text(code) => lookup(&code),
        _ => lookup("en"),
    }
}

fn configure(t: &Text) {
    define(&[
        Spec {
            key: "language".into(),
            title: t.language.into(),
            description: None,
            kind: Kind::Select(Select {
                default: "en".into(),
                options: LANGUAGES
                    .iter()
                    .map(|l| Choice {
                        value: l.code.into(),
                        label: l.name.into(),
                    })
                    .collect(),
            }),
        },
        Spec {
            key: "includeGroups".into(),
            title: t.groups.into(),
            description: None,
            kind: Kind::Switch(SwitchSpec {
                default: true,
                holds: None,
            }),
        },
        Spec {
            key: "cooldown".into(),
            title: t.cooldown.into(),
            description: Some(t.limit.into()),
            kind: Kind::Number(DEFAULT_SECONDS as f64),
        },
        Spec {
            key: "backgroundSound".into(),
            title: t.sound.into(),
            description: Some(t.hint.into()),
            kind: Kind::Switch(SwitchSpec {
                default: false,
                holds: None,
            }),
        },
        Spec {
            key: "test".into(),
            title: t.test.into(),
            description: None,
            kind: Kind::Button(None),
        },
    ]);
}

fn delay() -> u64 {
    match get("cooldown") {
        Value::Number(seconds) => policy::cooldown_ms(seconds),
        _ => DEFAULT_SECONDS * 1000,
    }
}

fn reading(channel: u64) -> bool {
    current_place().channel == Some(channel) && window_focused() == Some(true)
}

async fn chime(preview: bool) {
    if !matches!(get("backgroundSound"), Value::Switch(true))
        || (!preview && window_focused() != Some(false))
    {
        return;
    }
    let notes = [
        Note::new(622.25, 85),
        Note::rest(20),
        Note::new(932.33, 125),
    ];
    if play(Sound::Bytes(melody(&notes, 0.4)), 18).await.is_err() && preview {
        notify("PMTypingNotify", Some(language().error), false);
    }
}

fn text(cell: &Cell) -> Option<&str> {
    match cell {
        Cell::Text(s) => Some(s),
        Cell::Blob(b) => std::str::from_utf8(b).ok(),
        _ => None,
    }
}

async fn typing(me: u64, user: u64, channel: u64) {
    if user == 0 || channel == 0 || me == 0 || user == me || reading(channel) {
        return;
    }
    let started = now();
    if !LAST.with_borrow(|last| last.ready(user, started, delay())) {
        return;
    }

    // One read from Phoenix's local cache. Private channels use a zero guild prefix.
    let keys = vec![format!("{user:020}"), format!("{:020}:{channel:020}", 0)];
    let result = sql(LOOKUP.to_owned(), keys).await;
    let Ok(rows) = result else {
        write(Level::Debug, "PMTypingNotify: local cache unavailable");
        return;
    };
    let Some([Cell::Integer(kind), global, username, avatar]) =
        rows.rows.first().map(Vec::as_slice)
    else {
        return;
    };
    match *kind {
        1 => {}
        3 if matches!(get("includeGroups"), Value::Switch(true)) => {}
        _ => return,
    }
    let Some(title) = policy::title(text(global), text(username)) else {
        return;
    };
    let picture = text(avatar).and_then(|hash| policy::avatar_url(user, hash));

    // The account, focused chat, or last alert can change during the asynchronous read.
    let at = now();
    if current_user() != Some(me) || reading(channel) || at.saturating_sub(started) > 10_000 {
        return;
    }
    if !LAST.with_borrow(|last| last.ready(user, at, delay())) {
        return;
    }
    if let Some(url) = picture {
        notify_picture(
            &title,
            Some(language().body),
            false,
            &url,
            PictureShape::Circle,
        );
    } else {
        notify(&title, Some(language().body), false);
    }
    LAST.with_borrow_mut(|last| last.record(user, at));
    chime(false).await;
}

struct PmTypingNotify;

#[velacord_sdk::plugin(
    grants: [gateway, audio],
    platform: "desktop",
    description: "PMTypingNotify • Get notified when someone starts typing in a private chat.",
    author: "Dupl3xx",
    version: "1.1.0",
    enabled: true,
)]
impl Plugin for PmTypingNotify {
    async fn init() -> Result<(), String> {
        configure(lookup("en"));
        let saved = language();
        if saved.code != "en" {
            configure(saved);
        }
        let all = Filter {
            channel: None,
            guild: None,
            author: None,
        };
        HOOK.set(Some(subscribe(TYPING, Event::TypingStart.name(), all)?));
        Ok(())
    }

    async fn gateway_event(tag: u32, payload: &Payload) {
        if tag != TYPING || payload.guild().is_some() {
            return;
        }
        let (Some(me), Some(channel)) = (current_user(), payload.channel()) else {
            return;
        };
        let Some(user) = payload.json().get("user_id").and_then(|v| v.unsigned()) else {
            return;
        };
        typing(me, user, channel).await;
    }

    async fn setting_changed(key: String, value: Value) {
        if key == "language"
            && let Value::Text(code) = value
        {
            configure(lookup(&code));
        }
    }

    async fn setting_pressed(key: String) {
        if key == "test" {
            notify(
                &format!("PMTypingNotify · {}", language().preview),
                Some(language().body),
                false,
            );
            chime(true).await;
        }
    }

    async fn account_switched(_user: u64) {
        LAST.set(Cooldowns::default());
    }
}
