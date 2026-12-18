import UIKit
import Security
import Capacitor
import Vision
import SwiftUI
import AlarmKit
import WebKit
import CoreImage
import UserNotifications

@available(iOS 26.0, *)
struct NexaAlarmMeta: AlarmMetadata {
    var duty: String
}

final class NexaBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(NexaNativePlugin())
    }
}

@objc(NexaNativePlugin)
public class NexaNativePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NexaNativePlugin"
    public let jsName = "NexaNative"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "localDataKey", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "recognizeFltLog", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "scheduleRosterAlarms", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "rosterAlarmStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "syncLeaveNotifications", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openRosterPortal", returnType: CAPPluginReturnPromise)
    ]
    private let alarmIdsKey = "nexa.rosterAlarmIds"
    private var camera: AcarsCamera?
    private var rosterCapture: RosterCaptureController?

    @objc func localDataKey(_ call: CAPPluginCall) {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "NexA.Universal.LocalStorage",
            kSecAttrAccount as String: "database-v1"
        ]
        var lookup = query
        lookup[kSecReturnData as String] = true
        var item: CFTypeRef?
        var status = SecItemCopyMatching(lookup as CFDictionary, &item)
        if status == errSecItemNotFound && call.getBool("create") == true {
            var bytes = [UInt8](repeating: 0, count: 32)
            guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else {
                call.reject("Secure randomness unavailable."); return
            }
            var entry = query
            entry[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
            entry[kSecValueData as String] = Data(bytes)
            status = SecItemAdd(entry as CFDictionary, nil)
            guard status == errSecSuccess || status == errSecDuplicateItem else {
                call.reject("Device key storage unavailable."); return
            }
            status = SecItemCopyMatching(lookup as CFDictionary, &item)
        }
        guard status == errSecSuccess, let key = item as? Data, key.count == 32 else {
            call.reject("Device key unavailable."); return
        }
        call.resolve(["key": key.base64EncodedString()])
    }

    @objc func recognizeFltLog(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [self] in
            guard UIImagePickerController.isSourceTypeAvailable(.camera) else {
                call.reject("The camera is not available on this device.")
                return
            }
            guard let host = self.bridge?.viewController else {
                call.reject("The camera could not be opened.")
                return
            }
            let picker = UIImagePickerController()
            picker.sourceType = .camera
            picker.cameraCaptureMode = .photo
            picker.modalPresentationStyle = .fullScreen
            let session = AcarsCamera { [weak self] image in
                self?.camera = nil
                guard let image else {
                    call.reject("The photo was cancelled.")
                    return
                }
                self?.readFltLog(image, call: call)
            }
            picker.delegate = session
            self.camera = session
            host.present(picker, animated: true)
        }
    }

    @objc func rosterAlarmStatus(_ call: CAPPluginCall) {
        guard #available(iOS 26.0, *) else {
            call.resolve(["alarmKit": false, "authorized": "unavailable"])
            return
        }
        let state = AlarmManager.shared.authorizationState
        do {
            let alarms = try AlarmManager.shared.alarms.compactMap { alarm -> [String: Any]? in
                guard case .fixed(let date) = alarm.schedule else { return nil }
                return ["id": alarm.id.uuidString.lowercased(), "epochMs": date.timeIntervalSince1970 * 1000]
            }
            call.resolve(["alarmKit": true, "authorized": String(describing: state), "alarms": alarms])
        } catch { call.reject(error.localizedDescription) }
    }

    @objc func openRosterPortal(_ call: CAPPluginCall) {
        guard let rawUrl = call.getString("url"), let month = call.getString("month") else {
            call.reject("Select a roster month."); return
        }
        guard month.range(of: #"^\d{4}-(0[1-9]|1[0-2])$"#, options: .regularExpression) != nil else {
            call.reject("Select a roster month."); return
        }
        guard let url = URL(string: rawUrl), url.scheme?.lowercased() == "https",
              url.user == nil, url.password == nil else {
            call.reject("Enter an HTTPS portal address without embedded credentials."); return
        }
        DispatchQueue.main.async { [weak self] in
            guard let self, let host = self.bridge?.viewController else {
                call.reject("The portal window could not be opened."); return
            }
            if self.rosterCapture != nil {
                call.reject("A roster portal is already open."); return
            }
            let controller = RosterCaptureController(portal: url, month: month) { [weak self] result in
                // Drop the secondary portal controller before Cap hands large JSON to the main WebView.
                self?.rosterCapture = nil
                switch result {
                case .cancelled:
                    call.resolve(["cancelled": true])
                case .failed(let message):
                    call.reject(message)
                case .captured(let json, let summary):
                    call.resolve([
                        "json": json,
                        "summary": [
                            "start": summary.start,
                            "end": summary.end,
                            "crew": summary.crew,
                            "rows": summary.rows
                        ] as [String: Any]
                    ])
                }
            }
            self.rosterCapture = controller
            let nav = UINavigationController(rootViewController: controller)
            nav.modalPresentationStyle = .fullScreen
            host.present(nav, animated: true)
        }
    }

    @objc func scheduleRosterAlarms(_ call: CAPPluginCall) {
        guard #available(iOS 26.0, *) else {
            call.reject("AlarmKit requires iOS 26. This iPhone can open NexA, but it cannot set a system alarm.")
            return
        }
        let alarms = call.getArray("alarms", JSObject.self) ?? []
        let signature = call.getString("signature") ?? ""
        Task {
            do {
                let state = try await AlarmManager.shared.requestAuthorization()
                guard state == .authorized else {
                    call.reject("Alarm permission was not granted.")
                    return
                }
                let previous = UserDefaults.standard.stringArray(forKey: self.alarmIdsKey) ?? []
                let partial = call.getBool("partial") ?? false
                let cancel = partial ? (call.getArray("cancelIds", String.self) ?? []) : previous
                let live = Set(try AlarmManager.shared.alarms.map { $0.id })
                for raw in cancel {
                    if let id = UUID(uuidString: raw), live.contains(id) { try AlarmManager.shared.cancel(id: id) }
                }
                let cancelled = Set(cancel.map { $0.lowercased() })
                var kept: [String] = partial ? previous.filter { !cancelled.contains($0.lowercased()) } : []
                for item in alarms {
                    guard let rawId = item["id"] as? String, let id = UUID(uuidString: rawId) else { continue }
                    let epoch = (item["epochMs"] as? NSNumber)?.doubleValue ?? (item["epochMs"] as? Double) ?? 0
                    let when = Date(timeIntervalSince1970: epoch / 1000)
                    if when <= Date() { continue }
                    let title = item["title"] as? String ?? "Roster"
                    let symbol = item["symbol"] as? String ?? "bell"
                    let tintName = item["tint"] as? String ?? "slate"
                    let button = AlarmButton(text: LocalizedStringResource(stringLiteral: "Stop"), textColor: .white, systemImageName: symbol)
                    let alert = AlarmPresentation.Alert(title: LocalizedStringResource(stringLiteral: title), stopButton: button, secondaryButton: button, secondaryButtonBehavior: .custom)
                    let attributes = AlarmAttributes<NexaAlarmMeta>(presentation: AlarmPresentation(alert: alert), metadata: NexaAlarmMeta(duty: title), tintColor: Self.tint(tintName))
                    let configuration = AlarmManager.AlarmConfiguration<NexaAlarmMeta>.alarm(schedule: .fixed(when), attributes: attributes)
                    _ = try await AlarmManager.shared.schedule(id: id, configuration: configuration)
                    kept.append(id.uuidString)
                }
                UserDefaults.standard.set(kept, forKey: self.alarmIdsKey)
                UserDefaults.standard.set(signature, forKey: "nexa.rosterAlarmSignature")
                call.resolve(["ok": true, "count": kept.count])
            } catch {
                call.reject("AlarmKit could not program the roster. \(error.localizedDescription)")
            }
        }
    }

    @objc func syncLeaveNotifications(_ call: CAPPluginCall) {
        let notifications = call.getArray("notifications", JSObject.self) ?? []
        Task {
            do {
                let center = UNUserNotificationCenter.current()
                let previous = await center.pendingNotificationRequests()
                let prefix = "nexa.leave:"
                let owned = previous.filter { $0.identifier.hasPrefix(prefix) }
                // Reserve the OS queue for the nearest reminders; replenish on the next app refresh.
                let capacity = max(0, 64 - (previous.count - owned.count))
                let pending = notifications.filter { (($0["epochMs"] as? NSNumber)?.doubleValue ?? 0) > Date().timeIntervalSince1970 * 1000 }
                    .sorted { (($0["epochMs"] as? NSNumber)?.doubleValue ?? 0) < (($1["epochMs"] as? NSNumber)?.doubleValue ?? 0) }
                let scheduled = Array(pending.prefix(capacity))
                let wanted = Set(scheduled.compactMap { $0["id"] as? String }.map { "nexa." + $0 })
                let obsolete = owned.filter { !wanted.contains($0.identifier) }.map { $0.identifier }
                center.removePendingNotificationRequests(withIdentifiers: obsolete)
                center.removeDeliveredNotifications(withIdentifiers: obsolete)
                if notifications.isEmpty { call.resolve(["count": 0]); return }
                guard try await center.requestAuthorization(options: [.alert, .sound]) else {
                    call.reject("Allow NexA notifications in system Settings for Leave Home reminders."); return
                }
                guard !scheduled.isEmpty || pending.isEmpty else {
                    call.reject("The system notification queue is full; Leave Home reminders could not be scheduled."); return
                }
                for item in scheduled {
                    guard let id = item["id"] as? String,
                          let epoch = (item["epochMs"] as? NSNumber)?.doubleValue else { continue }
                    let when = Date(timeIntervalSince1970: epoch / 1000)
                    guard when > Date() else { continue }
                    let content = UNMutableNotificationContent()
                    content.title = "NexA"
                    content.body = item["body"] as? String ?? ""
                    content.sound = .default
                    var calendar = Calendar(identifier: .gregorian)
                    calendar.timeZone = TimeZone(secondsFromGMT: 0)!
                    let parts = calendar.dateComponents([.year,.month,.day,.hour,.minute,.second,.timeZone], from: when)
                    let trigger = UNCalendarNotificationTrigger(dateMatching: parts, repeats: false)
                    try await center.add(UNNotificationRequest(identifier: "nexa." + id, content: content, trigger: trigger))
                }
                call.resolve(["count": scheduled.count, "deferred": pending.count - scheduled.count])
            } catch { call.reject(error.localizedDescription) }
        }
    }

    private func readFltLog(_ image: UIImage, call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let base = Self.upright(image) else {
                call.reject("The photo could not be read.")
                return
            }
            DispatchQueue.global(qos: .userInitiated).async {
                do { call.resolve(["text": try self.transcribe(base)]) }
                catch { call.reject(error.localizedDescription) }
            }
        }
    }

    private func transcribe(_ image: CGImage) throws -> String {
        let first = try Self.recognize(image)
        let firstText = Self.lines(first)
        guard let refined = Self.sharpened(image, observations: first) else { return firstText }
        let secondText = Self.lines(try Self.recognize(refined))
        return Self.readingScore(secondText) >= Self.readingScore(firstText) ? secondText : firstText
    }

    private static func recognize(_ image: CGImage) throws -> [VNRecognizedTextObservation] {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = false
        request.minimumTextHeight = 0.008
        request.customWords = ["AOC","BEGIN","END","FLT","NUM","SCHED","DATE","DEPT","DEST","OUT","OFF","ON","IN","TIME","FOB","FLIGHT","BLOCK","CN"]
        try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
        return (request.results as? [VNRecognizedTextObservation]) ?? []
    }

    private static func lines(_ observations: [VNRecognizedTextObservation]) -> String {
        let sorted = observations.sorted { $0.boundingBox.midY > $1.boundingBox.midY }
        var rows: [[VNRecognizedTextObservation]] = []
        for observation in sorted {
            let box = observation.boundingBox
            if let anchor = rows.last?.first?.boundingBox,
               abs(anchor.midY - box.midY) <= min(anchor.height, box.height) * 0.5 {
                rows[rows.count - 1].append(observation)
            } else {
                rows.append([observation])
            }
        }
        return rows.map { row in
            row.sorted { $0.boundingBox.minX < $1.boundingBox.minX }
                .compactMap(bestReading)
                .joined(separator: " ")
        }.joined(separator: "\n")
    }

    private static func bestReading(_ observation: VNRecognizedTextObservation) -> String? {
        let candidates = observation.topCandidates(3)
        guard let first = candidates.first else { return nil }
        let useful = #"^(\d{1,2}:\d{2}|\d{4}|\d{3}\.\d|[A-Z]{4}|CN-[A-Z0-9]+)$"#
        if let better = candidates.dropFirst().first(where: { candidate in
            candidate.confidence + 0.08 >= first.confidence &&
            candidate.string.range(of: useful, options: .regularExpression) != nil &&
            first.string.range(of: useful, options: .regularExpression) == nil
        }) {
            return better.string
        }
        return first.string
    }

    private static func sharpened(_ image: CGImage, observations: [VNRecognizedTextObservation]) -> CGImage? {
        guard !observations.isEmpty else { return nil }
        let width = CGFloat(image.width)
        let height = CGFloat(image.height)
        var union = CGRect.null
        for observation in observations {
            let box = observation.boundingBox
            union = union.union(CGRect(x: box.minX * width, y: box.minY * height, width: box.width * width, height: box.height * height))
        }
        let padded = union.insetBy(dx: -width * 0.04, dy: -height * 0.04)
            .intersection(CGRect(x: 0, y: 0, width: width, height: height))
        guard padded.width > 40, padded.height > 40 else { return nil }
        let contrasted = CIImage(cgImage: image).cropped(to: padded).applyingFilter("CIColorControls", parameters: [
            kCIInputSaturationKey: 0,
            kCIInputContrastKey: 1.4,
            kCIInputBrightnessKey: 0.04
        ])
        let factor = max(1, 2000 / contrasted.extent.width)
        let scaled = contrasted.transformed(by: CGAffineTransform(scaleX: factor, y: factor))
        return CIContext(options: [.useSoftwareRenderer: false]).createCGImage(scaled, from: scaled.extent)
    }

    private static func readingScore(_ text: String) -> Int {
        let upper = text.uppercased()
        var value = upper.split(whereSeparator: \.isNewline).filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }.count
        if upper.contains("AOC") { value += 12 }
        if upper.contains("FLT") { value += 8 }
        if upper.range(of: #"\d{1,2}:\d{2}"#, options: .regularExpression) != nil { value += 6 }
        return value
    }

    private static func upright(_ image: UIImage) -> CGImage? {
        if image.imageOrientation == .up, let cg = image.cgImage { return cg }
        let format = UIGraphicsImageRendererFormat()
        format.scale = image.scale
        return UIGraphicsImageRenderer(size: image.size, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: image.size))
        }.cgImage
    }

    @available(iOS 26.0, *)
    private static func tint(_ name: String) -> Color {
        switch name {
        case "blue": return .blue
        case "orange": return .orange
        case "purple": return .purple
        default: return .gray
        }
    }

}

private final class AcarsCamera: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
    private let finish: (UIImage?) -> Void
    init(_ finish: @escaping (UIImage?) -> Void) { self.finish = finish }
    func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
        let image = info[.originalImage] as? UIImage
        picker.dismiss(animated: true) { self.finish(image) }
    }
    func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
        picker.dismiss(animated: true) { self.finish(nil) }
    }
}

private struct RosterCaptureSummary {
    let start: String
    let end: String
    let crew: String
    let rows: Int
}

private enum RosterCaptureOutcome {
    case cancelled
    case failed(String)
    case captured(String, RosterCaptureSummary)
}

/// Secondary ephemeral WKWebView for AeroLINE JSON capture (no password storage).
private final class RosterCaptureController: UIViewController, WKNavigationDelegate, WKScriptMessageHandler, WKUIDelegate {
    private let portal: URL
    private let month: String
    private let finish: (RosterCaptureOutcome) -> Void
    private var webView: WKWebView!
    private var finished = false
    private let limit = 8 * 1024 * 1024

    init(portal: URL, month: String, finish: @escaping (RosterCaptureOutcome) -> Void) {
        self.portal = portal
        self.month = month
        self.finish = finish
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        title = "AeroLINE roster"
        navigationItem.leftBarButtonItem = UIBarButtonItem(barButtonSystemItem: .close, target: self, action: #selector(closePortal))
        navigationItem.rightBarButtonItem = UIBarButtonItem(title: "Capture", style: .done, target: self, action: #selector(manualCapture))

        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        let controller = config.userContentController
        controller.add(self, name: "nexaRosterCapture")
        controller.addUserScript(WKUserScript(source: Self.injectionSource, injectionTime: .atDocumentStart, forMainFrameOnly: false))
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(web)
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            web.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            web.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])
        webView = web
        web.load(URLRequest(url: portal))
    }

    deinit {
        releaseCaptureWebView()
    }

    @objc private func closePortal() {
        complete(.cancelled)
    }

    @objc private func manualCapture() {
        webView?.evaluateJavaScript("window.__nexaRosterFlush && window.__nexaRosterFlush()") { _, _ in }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "nexaRosterCapture", let body = message.body as? [String: Any],
              let json = body["json"] as? String else { return }
        guard json.utf8.count <= limit, let summary = Self.rosterSummary(json: json),
              summary.start.prefix(7) == month.prefix(7) else { return }
        complete(.captured(json, summary))
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else { decisionHandler(.cancel); return }
        if url.absoluteString == "about:blank" || url.scheme?.lowercased() == "https" {
            decisionHandler(.allow)
        } else {
            decisionHandler(.cancel)
        }
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if navigationAction.targetFrame == nil, let url = navigationAction.request.url {
            webView.load(URLRequest(url: url))
        }
        return nil
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        let ns = error as NSError
        if ns.code == NSURLErrorCancelled { return }
        complete(.failed("Portal page failed to load: \(error.localizedDescription)"))
    }

    /// Tear down the ephemeral capture WKWebView before Cap resolves with large JSON.
    private func releaseCaptureWebView() {
        guard let web = webView else { return }
        web.stopLoading()
        web.navigationDelegate = nil
        web.uiDelegate = nil
        web.configuration.userContentController.removeScriptMessageHandler(forName: "nexaRosterCapture")
        web.removeFromSuperview()
        webView = nil
    }

    private func complete(_ outcome: RosterCaptureOutcome) {
        guard !finished else { return }
        finished = true
        // Release secondary WKWebView memory first; only then dismiss and resolve Cap with capture JSON.
        releaseCaptureWebView()
        dismiss(animated: true) { self.finish(outcome) }
    }

    private static func rosterSummary(json: String) -> RosterCaptureSummary? {
        guard let data = json.data(using: .utf8),
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
        let candidates: [[String: Any]?] = [
            object,
            object["data"] as? [String: Any],
            object["result"] as? [String: Any],
            object["response"] as? [String: Any],
            object["body"] as? [String: Any]
        ]
        guard let root = candidates.compactMap({ $0 }).first(where: { ($0["mainCrewScheduleInfoList"] as? [Any])?.isEmpty == false }),
              let list = root["mainCrewScheduleInfoList"] as? [Any] else { return nil }
        func text(_ key: String) -> String {
            if let value = root[key] as? String { return value }
            if let value = root[key] as? NSNumber { return value.stringValue }
            return ""
        }
        return RosterCaptureSummary(
            start: String(text("schStartDate").prefix(10)),
            end: String(text("schEndDate").prefix(10)),
            crew: text("crewName"),
            rows: list.count
        )
    }

    private static let injectionSource = """
    (function(){
      if(window.__nexaRosterHooked)return;window.__nexaRosterHooked=true;
      var LIMIT=8*1024*1024,last='';
      function send(text){
        try{
          if(!text||text.length>LIMIT||text===last)return;
          last=text;
          window.webkit.messageHandlers.nexaRosterCapture.postMessage({json:String(text)});
        }catch(e){}
      }
      window.__nexaRosterFlush=function(){if(last)send(last)};
      var fetchRef=window.fetch;
      if(typeof fetchRef==='function'){
        window.fetch=function(){
          return fetchRef.apply(this,arguments).then(function(res){
            try{
              var ct=res.headers&&res.headers.get&&res.headers.get('content-type')||'';
              if(/json/i.test(ct))res.clone().text().then(send).catch(function(){});
            }catch(e){}
            return res;
          });
        };
      }
      var XO=XMLHttpRequest.prototype.open,XS=XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open=function(){this.__nexaUrl=arguments[1];return XO.apply(this,arguments)};
      XMLHttpRequest.prototype.send=function(){
        this.addEventListener('load',function(){
          try{
            var ct=this.getResponseHeader&&this.getResponseHeader('content-type')||'';
            if(/json/i.test(ct)&&typeof this.responseText==='string')send(this.responseText);
          }catch(e){}
        });
        return XS.apply(this,arguments);
      };
    })();
    """
}
