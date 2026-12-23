//! Штаб as an app for the Mac.

#[cfg(target_os = "macos")]
mod alert;
#[cfg(target_os = "macos")]
mod app;
#[cfg(target_os = "macos")]
mod menus;

#[cfg(target_os = "macos")]
fn main() {
    app::run(std::env::args().any(|word| word == "--check"));
}

#[cfg(not(target_os = "macos"))]
fn main() {
    eprintln!("This is the app for the Mac. Elsewhere there is the service: cargo run -p shtab");
}
