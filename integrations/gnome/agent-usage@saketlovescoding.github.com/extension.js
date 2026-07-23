import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Soup from 'gi://Soup?version=3.0';
import St from 'gi://St';

import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

const API = 'http://127.0.0.1:4141';
const compact = value => {
  const n = Number(value || 0);
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return `${Math.round(n)}`;
};
const money = value => `$${Number(value || 0).toFixed(value < 1 ? 2 : 2)}`;

const UsageIndicator = GObject.registerClass(
class UsageIndicator extends PanelMenu.Button {
  _init() {
    super._init(0.0, 'Agent Usage');
    this._session = new Soup.Session({ timeout: 10 });
    this._timer = null;

    const panelBox = new St.BoxLayout({ style_class: 'panel-status-menu-box' });
    panelBox.add_child(new St.Icon({ icon_name: 'utilities-system-monitor-symbolic', style_class: 'system-status-icon' }));
    this._panelLabel = new St.Label({ text: 'Usage', y_align: 2, style_class: 'agent-usage-panel-label' });
    panelBox.add_child(this._panelLabel);
    this.add_child(panelBox);

    this._content = new PopupMenu.PopupBaseMenuItem({ reactive: false, can_focus: false });
    const card = new St.BoxLayout({ vertical: true, style_class: 'agent-usage-card' });
    this._heading = new St.Label({ text: 'Agent Usage', style_class: 'agent-usage-heading' });
    this._subheading = new St.Label({ text: 'Loading today’s activity…', style_class: 'agent-usage-subheading' });
    card.add_child(this._heading); card.add_child(this._subheading);
    this._rows = {};
    for (const [key, label] of [['tokens','Tokens'], ['cache','Cache read'], ['sessions','Sessions'], ['messages','Messages'], ['tools','Tool calls'], ['cost','Estimated cost']]) {
      const row = new St.BoxLayout({ style_class: 'agent-usage-row' });
      const left = new St.Label({ text: label, x_expand: true, style_class: 'agent-usage-key' });
      const right = new St.Label({ text: '—', style_class: 'agent-usage-value' });
      row.add_child(left); row.add_child(right); card.add_child(row); this._rows[key] = right;
    }
    this._providers = new St.Label({ text: 'Claude —  ·  Codex —', style_class: 'agent-usage-subheading' });
    card.add_child(this._providers); this._content.add_child(card); this.menu.addMenuItem(this._content);
    this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
    const refresh = new PopupMenu.PopupMenuItem('Refresh now');
    refresh.connect('activate', () => this.refresh()); this.menu.addMenuItem(refresh);
    const open = new PopupMenu.PopupMenuItem('Open full dashboard');
    open.connect('activate', () => Gio.AppInfo.launch_default_for_uri(API, null)); this.menu.addMenuItem(open);

    this.menu.connect('open-state-changed', (_menu, opened) => { if (opened) this.refresh(); });
    this.refresh();
    this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 60, () => { this.refresh(); return GLib.SOURCE_CONTINUE; });
  }

  refresh() {
    const today = GLib.DateTime.new_now_local().format('%F');
    const message = Soup.Message.new('GET', `${API}/api/usage?from=${today}&to=${today}`);
    this._session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, null, (session, result) => {
      try {
        const bytes = session.send_and_read_finish(result);
        if (message.get_status() !== Soup.Status.OK) throw new Error(`HTTP ${message.get_status()}`);
        const report = JSON.parse(new TextDecoder().decode(bytes.get_data()));
        this._render(report);
      } catch (error) { this._showError(error); }
    });
  }

  _render(report) {
    const t = report.totals;
    this._panelLabel.text = compact(t.totalTokens);
    this._subheading.text = `Today · updated ${GLib.DateTime.new_now_local().format('%H:%M')}`;
    this._subheading.remove_style_class_name('agent-usage-error');
    this._rows.tokens.text = compact(t.totalTokens);
    this._rows.cache.text = compact(t.cacheRead);
    this._rows.sessions.text = `${t.sessions}`;
    this._rows.messages.text = compact(t.messages);
    this._rows.tools.text = compact(t.toolCalls);
    this._rows.cost.text = money(t.cost);
    const claude = report.providers.find(p => p.name === 'claude');
    const codex = report.providers.find(p => p.name === 'codex');
    this._providers.text = `Claude ${compact((claude?.input || 0) + (claude?.output || 0))}  ·  Codex ${compact((codex?.input || 0) + (codex?.output || 0))}`;
  }

  _showError(error) {
    this._panelLabel.text = 'Usage';
    this._subheading.text = 'Tracker service is unavailable';
    this._subheading.add_style_class_name('agent-usage-error');
  }

  destroy() {
    if (this._timer) GLib.source_remove(this._timer);
    this._session.abort();
    super.destroy();
  }
});

export default class AgentUsageExtension extends Extension {
  enable() {
    this._indicator = new UsageIndicator();
    Main.panel.addToStatusArea(this.uuid, this._indicator, 1, 'right');
  }
  disable() {
    this._indicator?.destroy();
    this._indicator = null;
  }
}
