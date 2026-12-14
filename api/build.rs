// Migrations are embedded at compile time (`sqlx::migrate!` in main.rs), so a new or changed file in
// migrations/ must rebuild the binary even when no Rust code changed; without this, cargo keeps the old list.
fn main() {
    println!("cargo:rerun-if-changed=migrations");
}
