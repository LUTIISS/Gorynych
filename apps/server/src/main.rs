use anyhow::{Context as _, Result, bail};
use gorynych_core::Paths;
use gorynych_server::{Home, Service, USUAL_PORT, home_address, new_link};
use tokio::signal::unix::{SignalKind, signal};

const HELP: &str = "Горыныч: чаты с агентами на подписках этого Mac

  gorynych serve    запустить службу
  gorynych link     одноразовая ссылка, чтобы подключить браузер или телефон

Переменные: GORYNYCH_PORT (8800), GORYNYCH_DATA (папка данных)";

fn main() -> Result<()> {
    let order = std::env::args().nth(1);
    let port = std::env::var("GORYNYCH_PORT")
        .ok()
        .map_or(Ok(USUAL_PORT), |port| port.parse())
        .context("GORYNYCH_PORT: это не порт")?;
    let runtime = tokio::runtime::Runtime::new()?;
    match order.as_deref() {
        Some("serve") => runtime.block_on(serve(port)),
        Some("link") => link(port),
        None | Some("help" | "--help" | "-h") => {
            println!("{HELP}");
            Ok(())
        }
        Some(other) => bail!("Не знаю команды {other}\n\n{HELP}"),
    }
}

async fn serve(port: u16) -> Result<()> {
    let service = Service::start(&Paths::usual()?, Home::at(port).await?).await?;
    eprintln!("Горыныч работает: {}", home_address(port));
    let (mut ended, mut closed) = (signal(SignalKind::terminate())?, signal(SignalKind::interrupt())?);
    tokio::select! {
        _ = ended.recv() => {}
        _ = closed.recv() => {}
    }
    service.server.core.close().await;
    Ok(())
}

fn link(port: u16) -> Result<()> {
    let paths = Paths::usual()?;
    let (url, _) = new_link(&home_address(port), |code, ends| paths.add_link(code, ends))?;
    println!("{url}\n\nСсылка сработает один раз в течение 5 минут.");
    Ok(())
}
