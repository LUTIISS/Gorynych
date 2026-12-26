use anyhow::{Context as _, Result, bail};
use gorynych_core::{Paths, language, log, say, word};
use gorynych_server::{Home, Service, USUAL_PORT, home_of, new_link};
use tokio::signal::unix::{SignalKind, signal};

const HELP: [&str; 2] = [
    "Горыныч: чаты с агентами на подписках этого Mac

  gorynych serve    запустить службу
  gorynych link     одноразовая ссылка, чтобы подключить браузер или телефон

Переменные: GORYNYCH_PORT (8800), GORYNYCH_DATA (папка данных), GORYNYCH_LANGUAGE (ru или en)",
    "Gorynych: chats with agents on the subscriptions of this Mac

  gorynych serve    start the service
  gorynych link     a link that works once, to connect a browser or a phone

Variables: GORYNYCH_PORT (8800), GORYNYCH_DATA (the folder with the data), GORYNYCH_LANGUAGE (ru or en)",
];

fn main() -> Result<()> {
    // The words of a command are for whoever sits at this Mac. The service asks the setting later.
    language::learn_from_the_mac();
    let help = word!(HELP[0], HELP[1]);
    let order = std::env::args().nth(1);
    let port = std::env::var("GORYNYCH_PORT")
        .ok()
        .map_or(Ok(USUAL_PORT), |port| port.parse())
        .context(word!("GORYNYCH_PORT: это не порт", "GORYNYCH_PORT: that is not a port"))?;
    let runtime = tokio::runtime::Runtime::new()?;
    match order.as_deref() {
        Some("serve") => runtime.block_on(serve(port)),
        Some("link") => link(port),
        None | Some("help" | "--help" | "-h") => {
            println!("{help}");
            Ok(())
        }
        Some(other) => bail!(say!("Не знаю команды {other}\n\n{help}", "There is no command {other}\n\n{help}")),
    }
}

async fn serve(port: u16) -> Result<()> {
    let paths = Paths::usual()?;
    log::begin(&paths.logs);
    let service = Service::start(&paths, Home::at(port).await?, false).await?;
    eprintln!("{}", say!("Горыныч работает: {}", "Gorynych is running: {}", service.server.home()));
    let (mut ended, mut closed) = (signal(SignalKind::terminate())?, signal(SignalKind::interrupt())?);
    tokio::select! {
        _ = ended.recv() => {}
        _ = closed.recv() => {}
    }
    service.server.close().await;
    Ok(())
}

fn link(port: u16) -> Result<()> {
    let paths = Paths::usual()?;
    let (url, _) = new_link(&home_of(&paths, port)?, |code, ends| paths.add_link(code, ends))?;
    println!(
        "{}",
        say!(
            "{url}\n\nСсылка сработает один раз в течение 5 минут.",
            "{url}\n\nThe link works once, within 5 minutes."
        )
    );
    Ok(())
}
