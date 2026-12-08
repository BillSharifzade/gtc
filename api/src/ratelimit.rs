//! A small in-memory limiter for the public form endpoint: at most `max` requests per `window`
//! from one client address. Each rule (per minute, per hour) is its own `Limiter`.

use std::{
    collections::{HashMap, VecDeque},
    net::IpAddr,
    sync::Mutex,
    time::{Duration, Instant},
};

pub struct Limiter {
    max: usize,
    window: Duration,
    hits: Mutex<HashMap<IpAddr, VecDeque<Instant>>>,
}

impl Limiter {
    pub fn new(max: usize, window: Duration) -> Self {
        Self { max, window, hits: Mutex::default() }
    }

    /// Says whether the address is still under the limit, without recording anything.
    /// Used with `hit` to count only failures (wrong passwords).
    pub fn check(&self, ip: IpAddr) -> bool {
        let now = Instant::now();
        let hits = self.hits.lock().unwrap_or_else(|e| e.into_inner());
        hits.get(&ip).is_none_or(|q| q.iter().filter(|t| now.duration_since(**t) < self.window).count() < self.max)
    }

    /// Records one event for the address.
    pub fn hit(&self, ip: IpAddr) {
        self.allow(ip);
    }

    /// Records a request and says whether it fits into the limit.
    pub fn allow(&self, ip: IpAddr) -> bool {
        let (max, window, now) = (self.max, self.window, Instant::now());
        let mut hits = self.hits.lock().unwrap_or_else(|e| e.into_inner());
        // Keep the table from growing without bound under a flood of addresses
        if hits.len() > 20_000 {
            hits.retain(|_, q| q.back().is_some_and(|t| now.duration_since(*t) < window));
        }
        let q = hits.entry(ip).or_default();
        while q.front().is_some_and(|t| now.duration_since(*t) >= window) {
            q.pop_front();
        }
        if q.len() >= max {
            return false;
        }
        q.push_back(now);
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn failures_can_be_counted_separately() {
        let l = Limiter::new(2, Duration::from_secs(60));
        let ip: IpAddr = "10.0.0.9".parse().unwrap();
        assert!(l.check(ip) && l.check(ip) && l.check(ip));
        l.hit(ip);
        assert!(l.check(ip));
        l.hit(ip);
        assert!(!l.check(ip));
    }

    #[test]
    fn blocks_after_the_limit() {
        let l = Limiter::new(3, Duration::from_secs(60));
        let ip: IpAddr = "10.0.0.1".parse().unwrap();
        assert!((0..3).all(|_| l.allow(ip)));
        assert!(!l.allow(ip));
        assert!(l.allow("10.0.0.2".parse().unwrap()));
    }

    #[test]
    fn two_rules_do_not_share_a_counter() {
        let (minute, hour) = (Limiter::new(2, Duration::from_secs(60)), Limiter::new(5, Duration::from_secs(3600)));
        let ip: IpAddr = "10.0.0.1".parse().unwrap();
        assert!(minute.allow(ip) && hour.allow(ip));
        assert!(minute.allow(ip) && hour.allow(ip));
        assert!(!minute.allow(ip));
        assert!(hour.allow(ip));
    }
}
