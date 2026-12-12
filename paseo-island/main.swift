// 屏幕顶部显示看板三列的数量，鼠标移上去展开列表，点一条打开对应会话。
// 按住左右拖动，松手记住位置。右键可以重置位置或退出。
// 数据来自看板插件写的 ~/.paseo/board-island.json（电脑上的 Paseo 开着时每 30 秒至少更新一次）。
import AppKit
import Combine
import SwiftUI

struct IslandItem: Codable, Identifiable, Equatable {
    let title: String
    let `where`: String
    let column: String
    let alert: String?
    let link: String
    var id: String { link }
}

struct IslandState: Codable, Equatable {
    let at: String
    let running: Int
    let review: Int
    let done: Int
    let alerts: Int
    let items: [IslandItem]
}

final class Model: ObservableObject {
    @Published var state: IslandState?
    @Published var fresh = false
    @Published var expanded = false
    private let file = URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent(".paseo/board-island.json")
    private var timer: Timer?
    private let iso: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()

    init() {
        reload()
        timer = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in self?.reload() }
    }

    func reload() {
        guard let data = try? Data(contentsOf: file),
              let next = try? JSONDecoder().decode(IslandState.self, from: data) else {
            if state != nil { state = nil }
            if fresh { fresh = false }
            return
        }
        if next != state { state = next }
        let at = iso.date(from: next.at) ?? .distantPast
        let isFresh = Date().timeIntervalSince(at) < 90
        if isFresh != fresh { fresh = isFresh }
    }
}

func color(of item: IslandItem) -> Color {
    if item.alert != nil { return .orange }
    return item.column == "running" ? .green : Color(red: 0.4, green: 0.65, blue: 1)
}

struct BarRow: View {
    @ObservedObject var model: Model
    var body: some View {
        HStack(spacing: 6) {
            Circle().fill(dot).frame(width: 7, height: 7)
            if let s = model.state, model.fresh {
                Text("执行 \(s.running)")
                Spacer(minLength: 0)
                Text("待验 \(s.review)").foregroundStyle(s.review > 0 ? Color.cyan : .gray)
                Spacer(minLength: 0)
                Text("完成 \(s.done)").foregroundStyle(Color(white: 0.8))
            } else {
                Text("Paseo · 等待同步").foregroundStyle(Color.gray)
                Spacer(minLength: 0)
            }
        }
        .font(.system(size: 12, weight: .semibold))
        .monospacedDigit().lineLimit(1).minimumScaleFactor(0.76)
        .foregroundStyle(Color.white)
        .padding(.horizontal, 14)
    }

    var dot: Color {
        guard let s = model.state, model.fresh else { return .gray }
        if s.alerts > 0 { return .orange }
        return s.running > 0 ? .green : .gray
    }
}

struct Row: View {
    let item: IslandItem
    @State private var hover = false
    var body: some View {
        Button {
            if let url = URL(string: item.link), url.scheme == "paseo", url.host == "h" { NSWorkspace.shared.open(url) }
        } label: {
            HStack(alignment: .top, spacing: 8) {
                Circle().fill(color(of: item)).frame(width: 6, height: 6).padding(.top, 5)
                VStack(alignment: .leading, spacing: 2) {
                    Text(item.title).font(.system(size: 12, weight: .medium)).foregroundStyle(Color.white).lineLimit(1)
                    if let alert = item.alert {
                        Text(alert).font(.system(size: 11)).foregroundStyle(Color.orange).lineLimit(1)
                    }
                    if !item.where.isEmpty {
                        Text(item.where).font(.system(size: 10.5)).foregroundStyle(Color.gray).lineLimit(1)
                    }
                }
                Spacer(minLength: 0)
            }
            .padding(.vertical, 5)
            .padding(.horizontal, 8)
            .background(RoundedRectangle(cornerRadius: 8).fill(Color.white.opacity(hover ? 0.1 : 0)))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { hover = $0 }
    }
}

struct IslandView: View {
    @ObservedObject var model: Model
    let barHeight: CGFloat
    var body: some View {
        VStack(spacing: 0) {
            BarRow(model: model).frame(height: barHeight)
            if model.expanded {
                if let s = model.state, model.fresh {
                    if s.items.isEmpty {
                        Text("没有执行中或待验收的会话").font(.system(size: 11)).foregroundStyle(Color.gray).padding(.vertical, 10)
                    } else {
                        ScrollView {
                            LazyVStack(alignment: .leading, spacing: 0) {
                                ForEach(s.items) { Row(item: $0) }
                            }
                            .padding(.horizontal, 6)
                        }
                    }
                    Text("正在执行 \(s.running)    待验收 \(s.review)    已完成 \(s.done)").font(.system(size: 10.5)).foregroundStyle(Color.gray)
                        .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 14).padding(.vertical, 6)
                } else {
                    Text("打开本机 Paseo 的侧边栏，等待看板同步").font(.system(size: 11)).foregroundStyle(Color.gray)
                        .padding(.horizontal, 14).padding(.vertical, 10)
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background(
            UnevenRoundedRectangle(bottomLeadingRadius: model.expanded ? 18 : 11, bottomTrailingRadius: model.expanded ? 18 : 11)
                .fill(Color.black)
        )
    }
}

final class IslandPanel: NSPanel {
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
    override func constrainFrameRect(_ frameRect: NSRect, to screen: NSScreen?) -> NSRect { frameRect }
}

final class HostView: NSHostingView<IslandView> {
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}

/// 整个窗口的底板：顶上那一条归它管（拖动、单击、右键），下面的列表交给 SwiftUI。
final class DragView: NSView {
    weak var controller: Controller?
    private var startMouse: CGFloat = 0
    private var startCenter: CGFloat = 0
    private var moved = false

    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override func hitTest(_ point: NSPoint) -> NSView? {
        let local = convert(point, from: superview)
        guard bounds.contains(local), let controller else { return nil }
        if local.y >= bounds.height - controller.barHeight { return self }
        return super.hitTest(point)
    }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        trackingAreas.forEach(removeTrackingArea)
        addTrackingArea(NSTrackingArea(rect: bounds, options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect], owner: self))
    }

    override func mouseEntered(with event: NSEvent) { controller?.hover(true) }
    override func mouseExited(with event: NSEvent) { controller?.hover(false) }

    override func mouseDown(with event: NSEvent) {
        guard let controller else { return }
        startMouse = NSEvent.mouseLocation.x
        startCenter = controller.centerX
        moved = false
        controller.dragging = true
    }

    override func mouseDragged(with event: NSEvent) {
        guard let controller else { return }
        let dx = NSEvent.mouseLocation.x - startMouse
        if abs(dx) > 2 {
            if !moved { controller.setExpanded(false) }
            moved = true
        }
        if moved { controller.move(to: startCenter + dx) }
    }

    override func mouseUp(with event: NSEvent) {
        guard let controller else { return }
        controller.dragging = false
        if moved { controller.savePosition() } else { controller.setExpanded(!controller.model.expanded) }
    }

    override func rightMouseDown(with event: NSEvent) {
        let menu = NSMenu()
        let reset = NSMenuItem(title: "回到默认位置", action: #selector(Controller.resetPosition), keyEquivalent: "")
        reset.target = controller
        menu.addItem(reset)
        let paseo = NSMenuItem(title: "打开 Paseo", action: #selector(Controller.openPaseo), keyEquivalent: "")
        paseo.target = controller
        menu.addItem(paseo)
        menu.addItem(.separator())
        menu.addItem(NSMenuItem(title: "退出小黑条", action: #selector(NSApplication.terminate(_:)), keyEquivalent: ""))
        NSMenu.popUpContextMenu(menu, with: event, for: self)
    }
}

@MainActor
final class Controller: NSObject {
    private let defaults: UserDefaults
    init(defaults: UserDefaults = .standard) { self.defaults = defaults }
    private var notch: ClosedRange<CGFloat>?
    private var host: HostView!
    let model = Model()
    var panel: IslandPanel!
    var barHeight: CGFloat = 32
    var barWidth: CGFloat = 190
    var centerX: CGFloat = 0
    var dragging = false
    private var defaultCenter: CGFloat = 0
    private var hoverWork: DispatchWorkItem?
    private var bag = Set<AnyCancellable>()
    private let savedKey = "centerOffset"
    private let expandedWidth: CGFloat = 360

    var screen: NSScreen { NSScreen.screens.first { $0.safeAreaInsets.top > 0 } ?? NSScreen.main ?? NSScreen.screens[0] }

    func setup() {
        measure()
        panel = IslandPanel(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.level = NSWindow.Level(rawValue: NSWindow.Level.statusBar.rawValue + 1)
        panel.collectionBehavior = [.canJoinAllSpaces, .stationary, .fullScreenAuxiliary, .ignoresCycle]
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.hidesOnDeactivate = false
        panel.isMovable = false

        let base = DragView()
        base.controller = self
        host = HostView(rootView: IslandView(model: model, barHeight: barHeight))
        host.sizingOptions = []
        host.autoresizingMask = [.width, .height]
        base.addSubview(host)
        panel.contentView = base
        host.frame = base.bounds

        model.$state.dropFirst().receive(on: RunLoop.main).sink { [weak self] _ in
            DispatchQueue.main.async { self?.layout() }
        }.store(in: &bag)
        model.$fresh.dropFirst().receive(on: RunLoop.main).sink { [weak self] _ in
            DispatchQueue.main.async { self?.layout() }
        }.store(in: &bag)
        NotificationCenter.default.addObserver(self, selector: #selector(screenChanged(_:)),
            name: NSApplication.didChangeScreenParametersNotification, object: nil)
        layout()
        panel.orderFrontRegardless()
    }

    @objc private func screenChanged(_ notification: Notification) {
        measure()
        host.rootView = IslandView(model: model, barHeight: barHeight)
        layout()
    }

    /// 贴着菜单栏，默认放在刘海左边。两侧留出空隙，避免遮住已有的灵动岛。
    func measure() {
        let s = screen
        let top = s.safeAreaInsets.top
        barHeight = top > 0 ? top : max(NSStatusBar.system.thickness, 24)
        if let left = s.auxiliaryTopLeftArea, let right = s.auxiliaryTopRightArea {
            let width = s.frame.width - left.width - right.width
            barWidth = max(width, 198)
            notch = (s.frame.minX + left.width - 16)...(s.frame.maxX - right.width + 16)
            defaultCenter = notch!.lowerBound - barWidth / 2
        } else {
            notch = nil
            barWidth = 198
            defaultCenter = s.frame.midX
        }
        let saved = defaults.object(forKey: savedKey) as? Double
        centerX = clamp(saved.map { s.frame.minX + CGFloat($0) } ?? defaultCenter)
    }

    func clamp(_ x: CGFloat) -> CGFloat {
        let f = screen.frame
        let half = barWidth / 2
        let bounded = min(max(x, f.minX + half), f.maxX - half)
        guard let notch else { return bounded }
        return bounded < f.midX ? min(bounded, notch.lowerBound - half) : max(bounded, notch.upperBound + half)
    }

    var expandedHeight: CGFloat {
        guard let s = model.state, model.fresh else { return barHeight + 40 }
        if s.items.isEmpty { return barHeight + 36 + 26 }
        let rows = s.items.prefix(9).reduce(CGFloat(0)) { sum, item in
            sum + 26 + (item.alert != nil ? 16 : 0) + (item.where.isEmpty ? 0 : 15)
        }
        return barHeight + rows + 30
    }

    func frame() -> NSRect {
        let f = screen.frame
        let width = model.expanded ? expandedWidth : barWidth
        let height = model.expanded ? expandedHeight : barHeight
        var left = f.minX
        var right = f.maxX
        if let notch {
            if centerX < f.midX { right = notch.lowerBound } else { left = notch.upperBound }
        }
        let x = min(max(centerX - width / 2, left), right - width)
        return NSRect(x: x, y: f.maxY - height, width: width, height: height)
    }

    func layout() { panel.setFrame(frame(), display: true) }

    func move(to x: CGFloat) {
        centerX = clamp(x)
        layout()
    }

    func savePosition() { defaults.set(Double(centerX - screen.frame.minX), forKey: savedKey) }

    @objc func resetPosition() {
        defaults.removeObject(forKey: savedKey)
        measure()
        layout()
    }

    @objc func openPaseo() {
        NSWorkspace.shared.open(URL(fileURLWithPath: "/Applications/Paseo.app"))
    }

    func hover(_ inside: Bool) {
        hoverWork?.cancel()
        if dragging { return }
        let work = DispatchWorkItem { [weak self] in
            guard let self, !self.dragging else { return }
            self.setExpanded(inside)
        }
        hoverWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + (inside ? 0.3 : 0.45), execute: work)
    }

    func setExpanded(_ expanded: Bool) {
        hoverWork?.cancel()
        guard model.expanded != expanded else { return }
        model.expanded = expanded
        layout()
    }
}

MainActor.assumeIsolated {
    let app = NSApplication.shared
    app.setActivationPolicy(.accessory)
    // 独立偏好域验证保存与恢复，不改用户的摆放位置。
    if CommandLine.arguments.contains("--check") {
        let suite = "zone.mindflow.paseo-island.check." + UUID().uuidString
        let prefs = UserDefaults(suiteName: suite)!
        let c = Controller(defaults: prefs)
        c.measure()
        let original = c.centerX
        let screen = c.screen.frame
        for x in [screen.maxX, screen.midX, screen.minX, screen.minX + screen.width * 0.35] {
            c.centerX = c.clamp(x)
            c.savePosition()
            let restored = Controller(defaults: prefs)
            restored.measure()
            precondition(restored.centerX == c.centerX)
            for expanded in [false, true] {
                restored.model.expanded = expanded
                let frame = restored.frame()
                precondition(screen.contains(frame) && frame.maxY == screen.maxY)
                if let left = c.screen.auxiliaryTopLeftArea, let right = c.screen.auxiliaryTopRightArea {
                    precondition(frame.maxX <= screen.minX + left.width || frame.minX >= screen.maxX - right.width)
                }
            }
        }
        prefs.removePersistentDomain(forName: suite)
        print("OK size=\(c.barWidth)x\(c.barHeight) default=\(original) screen=\(screen) fresh=\(c.model.fresh)")
        exit(0)
    }
    let controller = Controller()
    controller.setup()
    withExtendedLifetime(controller) { app.run() }
}
