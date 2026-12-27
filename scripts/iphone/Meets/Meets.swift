import XCTest

/// The hand of somebody with an iPhone in the home network of a Mac: they read the three steps in Safari and do what stands there, then come in with a
/// link and their face. `iphone.ts` beside the folder of this project has opened the door, says where it is, and shows the face.
final class Meets: XCTestCase {
  private let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
  private let settings = XCUIApplication(bundleIdentifier: "com.apple.Preferences")
  private let system = XCUIApplication(bundleIdentifier: "com.apple.springboard")
  private let given = ProcessInfo.processInfo.environment

  override func setUp() {
    continueAfterFailure = false
  }

  /// In the language of this iPhone.
  private func word(_ english: String, _ russian: String) -> String {
    given["LANGUAGE"] == "ru" ? russian : english
  }

  private func picture(_ name: String) {
    let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
    picture.name = name
    picture.lifetime = .keepAlways
    add(picture)
  }

  /// Whatever bears one of these words, in one of these programs. Without any it writes down what there is instead, so that one sees why.
  @discardableResult
  private func find(_ words: [String], in programs: [XCUIApplication], within patience: TimeInterval = 20, or fails: Bool = true) -> XCUIElement? {
    let until = Date().addingTimeInterval(patience)
    let bears = NSPredicate(format: "label IN %@ OR title IN %@ OR value IN %@", words, words, words)
    let begins = NSCompoundPredicate(orPredicateWithSubpredicates: words.map { NSPredicate(format: "label BEGINSWITH %@", $0) })
    repeat {
      for program in programs where program.state == .runningForeground || program == system {
        for wanted in [bears, begins] {
          for kind in [XCUIElement.ElementType.button, .link, .switch, .cell, .staticText, .any] {
            let found = program.descendants(matching: kind).matching(wanted).allElementsBoundByIndex.first { $0.exists && $0.isHittable }
            if let found { return found }
          }
        }
      }
      Thread.sleep(forTimeInterval: 0.5)
    } while Date() < until
    if fails {
      picture("not there: \(words[0])")
      for program in programs { print("WHAT IS THERE\n\(program.debugDescription)") }
      XCTFail("nowhere: \(words.joined(separator: " or "))")
    }
    return nil
  }

  private func press(_ words: String..., in programs: [XCUIApplication], within patience: TimeInterval = 20) {
    find(words, in: programs, within: patience)?.tap()
    print("PRESSED \(words[0])")
  }

  private func open(_ address: String) {
    XCUIDevice.shared.system.open(URL(string: address)!)
    XCTAssert(safari.wait(for: .runningForeground, timeout: 30))
  }

  func test1ReadsTheStepsAndTakesTheProfile() {
    open(given["STEPS"]!)
    find([word("Let this device get to know your Mac", "Познакомь это устройство с твоим Mac")], in: [safari], within: 40)
    picture("1 the steps")
    press(word("Get the profile", "Скачай профиль"), in: [safari])
    Thread.sleep(forTimeInterval: 2)
    picture("2 Safari asks")
    press(word("Allow", "Разрешить"), in: [safari, system])
    Thread.sleep(forTimeInterval: 2)
    picture("3 it is there")
    press(word("Close", "Закрыть"), "OK", in: [safari, system])
  }

  func test2InstallsIt() {
    settings.launch()
    picture("4 Settings")
    press(word("Profile Downloaded", "Профиль загружен"), in: [settings])
    Thread.sleep(forTimeInterval: 2)
    picture("5 the profile")
    press(word("Install", "Установить"), in: [settings])
    Thread.sleep(forTimeInterval: 2)
    picture("6 what it warns of")
    press(word("Install", "Установить"), in: [settings])
    Thread.sleep(forTimeInterval: 2)
    picture("7 once more")
    if let last = find([word("Install", "Установить")], in: [settings, system], within: 4, or: false) { last.tap() }
    Thread.sleep(forTimeInterval: 2)
    picture("8 installed")
    press(word("Done", "Готово"), in: [settings])
  }

  func test3SwitchesTheTrustOn() {
    settings.terminate()
    settings.launch()
    press(word("General", "Основные"), in: [settings])
    press(word("About", "Об этом устройстве"), in: [settings])
    settings.swipeUp(velocity: .fast)
    settings.swipeUp(velocity: .fast)
    picture("9 About")
    press(word("Certificate Trust Settings", "Доверие сертификатам"), in: [settings])
    Thread.sleep(forTimeInterval: 1)
    picture("10 the trust")
    let trust = settings.switches.firstMatch
    XCTAssert(trust.waitForExistence(timeout: 10))
    trust.coordinate(withNormalizedOffset: CGVector(dx: 0.93, dy: 0.5)).tap()
    Thread.sleep(forTimeInterval: 1)
    picture("11 what it asks")
    press(word("Continue", "Дальше"), "Продолжить", in: [settings, system])
    Thread.sleep(forTimeInterval: 1)
    picture("12 trusted")
  }

  func test4TheStepsSayThatItIsDone() {
    safari.activate()
    find([word("Done: this device knows your Mac.", "Готово: это устройство узнаёт твой Mac.")], in: [safari], within: 40)
    picture("13 the page has noticed it")
  }

  func test5ComesInWithALinkAndAFace() {
    open(given["LINK"]!)
    find([word("Connect this device", "Подключить это устройство")], in: [safari], within: 40)
    picture("14 the link")
    press(word("I understand, connect", "Понимаю, подключить"), in: [safari])
    Thread.sleep(forTimeInterval: 3)
    picture("15 the face")
    press(word("Confirm with Face ID", "Подтвердить с Face ID"), word("Confirm", "Подтвердить"), in: [safari])
    Thread.sleep(forTimeInterval: 3)
    picture("16 the key")
    if let on = find([word("Continue", "Продолжить"), word("Save Passkey", "Сохранить ключ доступа")], in: [safari, system], within: 8, or: false) { on.tap() }
    Thread.sleep(forTimeInterval: 8)
    picture("17 in")
    for program in [safari, system] { print("WHAT IS THERE\n\(program.debugDescription)") }
  }
}
