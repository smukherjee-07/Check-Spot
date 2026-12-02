import type { LegacyListRecord } from '../../../db/schema';

interface ListTabsProps {
  lists: LegacyListRecord[];
  currentListId: string;
  disabled?: boolean;
  onSelect: (id: string) => void;
  onCreate: () => void;
}

export default function ListTabs({ lists, currentListId, disabled = false, onSelect, onCreate }: ListTabsProps) {
  return (
    <nav className="wrap list-navigation" aria-label="Task lists">
      {lists.map((list) => (
        <button
          className={`chip${list.id === currentListId ? ' on' : ''}`}
          aria-current={list.id === currentListId ? 'page' : undefined}
          key={list.id}
          disabled={disabled}
          onClick={() => onSelect(list.id)}
        >
          {list.name}
        </button>
      ))}
      <button className="chip add-list-chip" disabled={disabled} onClick={onCreate}>＋ List</button>
    </nav>
  );
}
