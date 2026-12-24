//! The page is built by `pnpm build` in `web`. Without it the service still compiles, and says what to do.

fn main() {
    let page = std::path::Path::new("../../web/dist");
    println!("cargo::rerun-if-changed=../../web/dist");
    if !page.join("index.html").exists() {
        std::fs::create_dir_all(page).expect("web/dist cannot be made");
        let words = "<!doctype html><meta charset=\"utf-8\"><title>Горыныч</title><p>Страница ещё не собрана: pnpm build в папке web";
        std::fs::write(page.join("index.html"), words).expect("web/dist cannot be written");
    }
}
