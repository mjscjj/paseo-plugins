// 屏幕顶部显示看板三列的数量，鼠标移上去展开列表，点一条打开对应会话。
// 按住左右拖动，松手记住位置。右键可以重置位置或退出。
// 数据来自看板插件写的 ~/.paseo/board-island.json（电脑上的 Paseo 开着时每 30 秒至少更新一次）。
import AppKit
import Combine
import SwiftUI

struct IslandItem: Codable, Identifiable, Equatable {
    let title: String
    let `where`: String
    let alert: String?
    let link: String
    var id: String { link }
}

enum Tab: Int, CaseIterable {
    case running, review, done
    var label: String {
        switch self {
        case .running: return "执行"
        case .review: return "验收"
        case .done: return "完成"
        }
    }
    var empty: String {
        switch self {
        case .running: return "没有执行中的会话"
        case .review: return "没有待验收的会话"
        case .done: return "没有已完成的会话"
        }
    }
    var tint: Color {
        switch self {
        case .running: return .green
        case .review: return .cyan
        case .done: return Color(white: 0.85)
        }
    }
}

struct IslandState: Codable, Equatable {
    let at: String
    let running: [IslandItem]
    let review: [IslandItem]
    let done: [IslandItem]
    let unavailable: [String]

    subscript(tab: Tab) -> [IslandItem] {
        switch tab {
        case .running: return running
        case .review: return review
        case .done: return done
        }
    }
}

// 屏幕边缘和刘海会让展开的面板偏向一侧。绘制和点击共用同一组坐标。
struct TabStrip: Equatable {
    let x: CGFloat
    let width: CGFloat
    let statusWidth: CGFloat = 18
    var tabWidth: CGFloat { (width - statusWidth - 3) / CGFloat(Tab.allCases.count) }

    func tab(at windowX: CGFloat) -> Tab? {
        let offset = windowX - x - statusWidth
        guard offset >= 0, offset < tabWidth * CGFloat(Tab.allCases.count) else { return nil }
        return Tab(rawValue: Int(offset / tabWidth))
    }
}

final class Model: ObservableObject {
    @Published var state: IslandState?
    @Published var fresh = false
    @Published var expanded = false
    @Published var selected = Tab.running
    @Published var strip = TabStrip(x: 0, width: 198)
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

struct BarRow: View {
    @ObservedObject var model: Model

    var body: some View {
        HStack(spacing: 0) {
            if let s = model.state, model.fresh {
                Group {
                    if !s.unavailable.isEmpty {
                        Image(systemName: "exclamationmark.circle.fill")
                            .font(.system(size: 11, weight: .bold)).foregroundStyle(Color.orange)
                    } else {
                        let alert = s.running.contains { $0.alert != nil } || s.review.contains { $0.alert != nil }
                        Circle().fill(alert ? Color.orange : (s.running.isEmpty ? Color.gray : Color.green))
                            .frame(width: 7, height: 7)
                    }
                }
                .frame(width: model.strip.statusWidth)
                ForEach(Tab.allCases, id: \.self) { tab in
                    let active = model.expanded && model.selected == tab
                    HStack(spacing: 3) {
                        Text(tab.label).foregroundStyle(active ? Color.white : Color(white: 0.85))
                        Text("\(s[tab].count)").foregroundStyle(tab.tint).monospacedDigit()
                    }
                    .font(.system(size: 12, weight: .semibold))
                    .lineLimit(1).minimumScaleFactor(0.75)
                    .frame(width: model.strip.tabWidth)
                    .padding(.vertical, 3)
                    .background(Capsule().fill(active ? Color.white.opacity(0.20) : Color.clear))
                    .accessibilityElement(children: .combine)
                    .accessibilityAddTraits(active ? [.isButton, .isSelected] : .isButton)
                }
            } else {
                Text("Paseo · 等待同步").font(.system(size: 12)).foregroundStyle(Color.gray).padding(.leading, 14)
            }
        }
        .frame(width: model.strip.width, alignment: .leading)
        .padding(.leading, model.strip.x)
    }
}

struct Row: View {
    let item: IslandItem
    let tab: Tab
    @State private var hover = false
    var body: some View {
        Button {
            if let url = URL(string: item.link), url.scheme == "paseo", url.host == "h" { NSWorkspace.shared.open(url) }
        } label: {
            HStack(alignment: .top, spacing: 8) {
                Circle().fill(item.alert == nil ? tab.tint : Color.orange).frame(width: 6, height: 6).padding(.top, 5)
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
        VStack(alignment: .leading, spacing: 0) {
            BarRow(model: model).frame(height: barHeight)
            if model.expanded {
                if let s = model.state, model.fresh {
                    let rows = s[model.selected]
                    if !s.unavailable.isEmpty {
                        Text("未同步 · " + s.unavailable.joined(separator: "、"))
                            .font(.system(size: 11)).foregroundStyle(Color.orange)
                            .lineLimit(1).truncationMode(.tail)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.horizontal, 14).frame(height: 24)
                            .help(s.unavailable.joined(separator: "、"))
                    }
                    if rows.isEmpty {
                        Text(model.selected.empty).font(.system(size: 12)).foregroundStyle(Color.gray)
                            .frame(maxWidth: .infinity).frame(height: 44)
                    } else {
                        ScrollView {
                            LazyVStack(alignment: .leading, spacing: 0) {
                                ForEach(rows) { Row(item: $0, tab: model.selected) }
                            }
                            .padding(.horizontal, 6)
                        }
                        .id(model.selected)
                        .padding(.bottom, 8)
                    }
                } else {
                    Text("打开本机 Paseo 的侧边栏，等待看板同步").font(.system(size: 11)).foregroundStyle(Color.gray)
                        .padding(.horizontal, 14).padding(.vertical, 10)
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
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
    private var pressedTab: Tab?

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
        pressedTab = controller.model.strip.tab(at: event.locationInWindow.x)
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
        if moved {
            controller.savePosition()
        } else if let tab = pressedTab {
            controller.select(tab)
        } else {
            controller.setExpanded(!controller.model.expanded)
        }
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
        let header = barHeight + (s.unavailable.isEmpty ? 0 : 24)
        let items = s[model.selected]
        if items.isEmpty { return header + 44 }
        let rows = items.prefix(9).reduce(CGFloat(0)) { sum, item in
            sum + 26 + (item.alert != nil ? 16 : 0) + (item.where.isEmpty ? 0 : 15)
        }
        return min(screen.frame.height, header + rows + 8)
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

    func layout() {
        let rect = frame()
        let strip = TabStrip(x: centerX - barWidth / 2 - rect.minX, width: barWidth)
        if model.strip != strip { model.strip = strip }
        panel.setFrame(rect, display: true)
    }

    func select(_ tab: Tab) {
        hoverWork?.cancel()
        model.selected = tab
        model.expanded = true
        layout()
    }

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
            if inside && !self.model.expanded,
               let tab = self.model.strip.tab(at: self.panel.mouseLocationOutsideOfEventStream.x) {
                self.select(tab)
            } else {
                self.setExpanded(inside)
            }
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
            let collapsed = restored.frame()
            precondition(screen.contains(collapsed) && collapsed.maxY == screen.maxY)
            for tab in Tab.allCases {
                restored.model.selected = tab
                restored.model.expanded = true
                let frame = restored.frame()
                let start = collapsed.minX
                let strip = TabStrip(x: start - frame.minX, width: restored.barWidth)
                let click = strip.statusWidth + (CGFloat(tab.rawValue) + 0.5) * strip.tabWidth
                precondition(strip.tab(at: start + click - frame.minX) == tab)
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
