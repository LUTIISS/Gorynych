use anyhow::{Context as _, Result, bail};
use shtab_core::Paths;
use shtab_server::{Service, USUAL_PORT, listen, new_link};
use tokio::signal::unix::{SignalKind, signal};

const HELP: &str = "Штаб: чаты с агентами на подписках этого Mac

  shtab serve    запустить службу
  shtab link     одноразовая ссылка, чтобы подключить браузер или телефон

Переменные: SHTAB_PORT (8800), SHTAB_ADDRESS (адрес для других устройств), SHTAB_DATA (папка данных)";

fn main() -> Result<()> {
    let order = std::env::args().nth(1);
    let port = std::env::var("SHTAB_PORT")
        .ok()
        .map_or(Ok(USUAL_PORT), |port| port.parse())
        .context("SHTAB_PORT: это не порт")?;
    let address = std::env::var("SHTAB_ADDRESS").ok().filter(|address| !address.is_empty());
    let runtime = tokio::runtime::Runtime::new()?;
    match order.as_deref() {
        Some("serve") => runtime.block_on(serve(port, address)),
        Some("link") => link(port, address),
        None | Some("help" | "--help" | "-h") => {
            println!("{HELP}");
            Ok(())
        }
        Some(other) => bail!("Не знаю команды {other}\n\n{HELP}"),
    }
}

async fn serve(port: u16, address: Option<String>) -> Result<()> {
    let service = Service::start(&Paths::usual()?, listen(port).await?, address).await?;
    eprintln!("Штаб работает: http://localhost:{port}");
    let (mut ended, mut closed) = (signal(SignalKind::terminate())?, signal(SignalKind::interrupt())?);
    tokio::select! {
        _ = ended.recv() => {}
        _ = closed.recv() => {}
    }
    service.core.close().await;
    Ok(())
}

fn link(port: u16, address: Option<String>) -> Result<()> {
    let address = address.unwrap_or_else(|| format!("http://localhost:{port}"));
    let paths = Paths::usual()?;
    let (url, _) = new_link(&address, |code, ends| paths.add_link(code, ends))?;
    println!("{url}\n\nСсылка сработает один раз в течение 5 минут.");
    Ok(())
}
