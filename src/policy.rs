use std::collections::BTreeMap;

pub const DEFAULT_SECONDS: u64 = 60;
const MAX_SECONDS: u64 = 86_400;
const MAX_PEOPLE: usize = 1024;

pub fn cooldown_ms(seconds: f64) -> u64 {
    if !seconds.is_finite() || seconds < 0.0 {
        return DEFAULT_SECONDS * 1000;
    }
    (seconds.round() as u64).min(MAX_SECONDS) * 1000
}

pub fn title(global: Option<&str>, username: Option<&str>) -> Option<String> {
    [global, username].into_iter().flatten().find_map(|s| {
        let cleaned: String = s.chars().filter(|c| !c.is_control()).take(80).collect();
        let name = cleaned.trim();
        (!name.is_empty()).then(|| name.to_owned())
    })
}

pub fn avatar_url(user: u64, hash: &str) -> Option<String> {
    let digits = hash.strip_prefix("a_").unwrap_or(hash);
    (digits.len() == 32 && digits.bytes().all(|b| b.is_ascii_hexdigit()))
        .then(|| format!("https://cdn.discordapp.com/avatars/{user}/{hash}.png?size=128"))
}

#[derive(Default)]
pub struct Cooldowns(BTreeMap<u64, u64>);

impl Cooldowns {
    pub fn ready(&self, user: u64, now: u64, delay: u64) -> bool {
        self.0
            .get(&user)
            .is_none_or(|&last| now < last || now - last >= delay)
    }

    pub fn record(&mut self, user: u64, now: u64) {
        if self.0.len() >= MAX_PEOPLE {
            self.0
                .retain(|_, t| *t <= now && now - *t < MAX_SECONDS * 1000);
            if self.0.len() >= MAX_PEOPLE
                && let Some((&oldest, _)) = self.0.iter().min_by_key(|(_, t)| **t)
            {
                self.0.remove(&oldest);
            }
        }
        self.0.insert(user, now);
    }
}
