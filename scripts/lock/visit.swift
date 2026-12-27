// Goes where a browser goes and by the same road: through URLSession, which Safari uses too. For try.sh.
//
//   visit [--quic] ADDRESS…    one line for each: "came CODE ADDRESS", or "refused REASON ADDRESS"
import Foundation

let wanted = CommandLine.arguments.dropFirst()
for address in wanted where address.hasPrefix("https") {
  var request = URLRequest(url: URL(string: address)!, timeoutInterval: 8)
  request.httpMethod = "HEAD"
  request.assumesHTTP3Capable = wanted.contains("--quic")
  let done = DispatchSemaphore(value: 0)
  URLSession(configuration: .ephemeral).dataTask(with: request) { _, answer, problem in
    if let answer = answer as? HTTPURLResponse {
      print("came \(answer.statusCode) \(address)")
    } else {
      print("refused \((problem as NSError?)?.code ?? 0) \(address)")
    }
    done.signal()
  }.resume()
  done.wait()
}
