import UIKit
import Security
import Capacitor
import Vision
import SwiftUI
import AlarmKit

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
        CAPPluginMethod(name: "rosterAlarmStatus", returnType: CAPPluginReturnPromise)
    ]
    private let alarmIdsKey = "nexa.rosterAlarmIds"
    private var camera: AcarsCamera?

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
        call.resolve(["alarmKit": true, "authorized": String(describing: state)])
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
                for raw in previous {
                    if let id = UUID(uuidString: raw) { try? AlarmManager.shared.cancel(id: id) }
                }
                var kept: [String] = []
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

    private func readFltLog(_ image: UIImage, call: CAPPluginCall) {
        guard let cgImage = image.cgImage else {
            call.reject("The photo could not be read.")
            return
        }
        let request = VNRecognizeTextRequest { request, error in
            if let error {
                call.reject(error.localizedDescription)
                return
            }
            let observations = (request.results as? [VNRecognizedTextObservation]) ?? []
            let sorted = observations.sorted { $0.boundingBox.midY > $1.boundingBox.midY }
            var rows: [[VNRecognizedTextObservation]] = []
            for observation in sorted {
                let box = observation.boundingBox
                if let anchor = rows.last?.first?.boundingBox,
                   abs(anchor.midY - box.midY) <= min(anchor.height, box.height) * 0.65 {
                    rows[rows.count - 1].append(observation)
                } else {
                    rows.append([observation])
                }
            }
            let lines = rows.map { row in
                row.sorted { $0.boundingBox.minX < $1.boundingBox.minX }
                    .compactMap { $0.topCandidates(1).first?.string }
                    .joined(separator: " ")
            }
            call.resolve(["text": lines.joined(separator: "\n")])
        }
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = false
        let handler = VNImageRequestHandler(cgImage: cgImage, orientation: Self.orientation(image.imageOrientation), options: [:])
        DispatchQueue.global(qos: .userInitiated).async {
            do { try handler.perform([request]) }
            catch { call.reject(error.localizedDescription) }
        }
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

    private static func orientation(_ value: UIImage.Orientation) -> CGImagePropertyOrientation {
        switch value {
        case .up: return .up
        case .down: return .down
        case .left: return .left
        case .right: return .right
        case .upMirrored: return .upMirrored
        case .downMirrored: return .downMirrored
        case .leftMirrored: return .leftMirrored
        case .rightMirrored: return .rightMirrored
        @unknown default: return .up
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
