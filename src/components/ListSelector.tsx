import { ChevronDown, Pencil, Plus, Trash2 } from 'lucide-react';
import { inboxList } from '../services/storage';
import { useUIStore } from '../stores/uiStore';

export function ListSelector() {
  const data = useUIStore((state) => state.data);
  const menu = useUIStore((state) => state.menu);
  const setMenu = useUIStore((state) => state.setMenu);
  const setDialog = useUIStore((state) => state.setDialog);
  const setList = useUIStore((state) => state.setList);
  if (!data) return null;
  const active = data.lists.find((list) => list.id === data.preferences.activeListId) ?? data.lists[0];
  const inboxId = inboxList(data).id;
  const open = menu?.type === 'list';
  if (!active) return null;

  return (
    <div className="list-row">
      <div className="menu" data-menu>
        <button
          type="button"
          className="list-button"
          aria-label={`Current list, ${active.name}`}
          aria-expanded={open}
          onClick={() => setMenu(open ? null : { type: 'list' })}
        >
          <span>{active.name}</span>
          <ChevronDown size={16} aria-hidden="true" />
        </button>
        {open && (
          <div className="menu-popover list-popover" role="listbox" aria-label="Lists">
            {data.lists.map((list) => (
              <div key={list.id} className="list-option" role="presentation">
                <button type="button" role="option" aria-selected={list.id === active.id} onClick={() => void setList(list.id).then(() => setMenu(null))}>
                  <span className="list-option-label">{list.name}</span>
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Rename ${list.name}`}
                  onClick={() => setDialog({ type: 'rename-list', listId: list.id })}
                >
                  <Pencil size={16} aria-hidden="true" />
                </button>
                {list.id !== inboxId && (
                  <button
                    type="button"
                    className="icon-button danger"
                    aria-label={`Delete ${list.name}`}
                    onClick={() => setDialog({ type: 'delete-list', listId: list.id })}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      <button type="button" className="icon-button" aria-label="New list" onClick={() => setDialog({ type: 'create-list' })}>
        <Plus size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
