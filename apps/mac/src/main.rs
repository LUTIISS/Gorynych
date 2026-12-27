//! Gorynych as an app for the Mac.

#[cfg(target_os = "macos")]
mod alert;
#[cfg(target_os = "macos")]
mod app;
#[cfg(target_os = "macos")]
mod beside;
#[cfg(target_os = "macos")]
mod companion;
#[cfg(target_os = "macos")]
mod dock;
#[cfg(target_os = "macos")]
mod grip;
#[cfg(target_os = "macos")]
mod keep;
#[cfg(target_os = "macos")]
mod login;
#[cfg(target_os = "macos")]
mod menus;
#[cfg(target_os = "macos")]
mod microphones;
#[cfg(target_os = "macos")]
mod notices;
#[cfg(target_os = "macos")]
mod owner;
#[cfg(target_os = "macos")]
mod panel;
#[cfg(target_os = "macos")]
mod sheet;
#[cfg(target_os = "macos")]
mod update;

#[cfg(target_os = "macos")]
fn main() {
    app::run(std::env::args().any(|word| word == "--check"));
}

#[cfg(not(target_os = "macos"))]
fn main() {
    eprintln!("This is the app for the Mac. Elsewhere there is the service: cargo run -p gorynych");
}
