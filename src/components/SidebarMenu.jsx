import { ChevronDown } from 'lucide-react';
import { getMenuClosed, setMenuClosed } from '../store';
import { rollupDot } from '../utils/attention';

export function NavDot({ dot }) {
  if (!dot) return null;
  return (
    <span className={`nav-dot${dot.count ? ' nav-dot-count' : ''}`} role="img" aria-label={dot.text} title={dot.text}
      data-count={dot.count ? (dot.count > 99 ? '99+' : String(dot.count)) : undefined} />
  );
}

function NavItem({ item, currentView, dots, onPick }) {
  const Icon = item.icon;
  const active = item.view === currentView;
  const dot = dots[item.dotId || item.id];
  return (
    <div key={item.id} data-nav-item={item.id} className="nav-row">
      <button type="button" className={`nav-btn ${active ? 'nav-btn-active' : ''}`}
        aria-current={active ? 'page' : undefined} title={dot?.text ? `${item.label}: ${dot.text}` : item.label}
        onClick={() => onPick(item)}>
        <Icon size={18} /> <span>{item.label}</span>
        <NavDot dot={dot} />
      </button>
    </div>
  );
}

export default function SidebarMenu({ sections, currentView, onPick, dots = {}, rail = false }) {
  const closed = getMenuClosed();
  return (
    <div className="nav-groups">
      {sections.map((section) => {
        if (section.type === 'item') {
          return <NavItem key={section.item.id} item={section.item} currentView={currentView} dots={dots} onPick={onPick} />;
        }
        const isClosed = !rail && closed.includes(section.id);
        const rows = isClosed ? section.items.filter((item) => item.view === currentView) : section.items;
        const headDot = rollupDot(section.items.filter((item) => !rows.includes(item)).map((item) => item.dotId || item.id), dots);
        return (
          <div key={`group-${section.id}`} data-nav-group={section.id}
            className={`nav-group${isClosed && !rows.length ? ' nav-group-shut' : ''}${headDot ? ' nav-group-has-dot' : ''}`}>
            <div className="nav-group-head">
              <button type="button" className="nav-group-btn" data-keep-open
                aria-expanded={!isClosed} aria-controls={`nav-group-${section.id}`}
                title={`${isClosed ? 'Open' : 'Close'} ${section.label}${headDot ? ` - ${headDot.text}` : ''}`}
                onClick={() => setMenuClosed(closed.includes(section.id)
                  ? closed.filter((id) => id !== section.id) : [...closed, section.id])}>
                <span className="nav-group-label">{section.label}</span>
                <NavDot dot={headDot} />
                <ChevronDown size={14} className={`nav-group-chevron${isClosed ? ' closed' : ''}`} aria-hidden="true" />
              </button>
            </div>
            <div id={`nav-group-${section.id}`} className="nav-group-items">
              {rows.map((item) => <NavItem key={item.id} item={item} currentView={currentView} dots={dots} onPick={onPick} />)}
            </div>
          </div>
        );
      })}
    </div>
  );
}
