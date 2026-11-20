import { useState } from 'react';
import type { QtoneUtilityAmountOption } from '@workspace/api-client-react';

const PERIODS = [
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
];
const title = (s: string) => s ? s[0].toUpperCase() + s.slice(1) : 'Other';
const bundleName = (o: QtoneUtilityAmountOption) => (o.label || 'Bundle').replace(/_/g, ' ');

export function UtilityBundles({ options, selectedId, onSelect, typeLabel: requestedType, onFilterChange }: {
  options: QtoneUtilityAmountOption[];
  selectedId: string;
  typeLabel?: string;
  onFilterChange?: () => void;
  onSelect: (option: QtoneUtilityAmountOption) => void;
}) {
  const typeLabel = requestedType === 'bouquet' ? 'bouquet' : 'bundle';
  const [period, setPeriod] = useState(typeLabel === 'bouquet' ? '' : 'all');
  const [category, setCategory] = useState('all');
  const bundles = options.filter(o => o.bundleId);
  const categories = Array.from(new Set(bundles.map(o => o.category || 'other')));
  const periods = [...PERIODS, ...(bundles.some(o => !PERIODS.some(p => p.id === o.duration)) ? [{ id: 'other', label: 'Other validity' }] : [])];
  const forPeriod = (o: QtoneUtilityAmountOption, id: string) => id === 'other'
    ? !PERIODS.some(p => p.id === o.duration) : o.duration === id;
  const categoryOptions = bundles.filter(o => category === 'all' || (o.category || 'other') === category);
  return <div className="ut-bundles">
    <div className="ut-bundle-filters" role="group" aria-label="Bundle validity">
      {typeLabel !== 'bouquet' && <button type="button" aria-pressed={period === 'all'} onClick={() => { onFilterChange?.(); setPeriod('all'); }}>All ({categoryOptions.length})</button>}
      {periods.map(p => <button type="button" key={p.id} aria-pressed={period === p.id} onClick={() => { onFilterChange?.(); setPeriod(p.id); }}>
        {p.label} ({categoryOptions.filter(o => forPeriod(o, p.id)).length})
      </button>)}
    </div>
    <label className="ut-field"><span>{typeLabel === 'bouquet' ? 'Bouquet category' : 'Bundle type'}</span><select value={category} onChange={e => { onFilterChange?.(); setCategory(e.target.value); }}>
      <option value="all">{typeLabel === 'bouquet' ? 'All bouquet categories' : 'All data, voice and combo bundles'}</option>
      {categories.map(c => <option key={c} value={c}>{title(c)}</option>)}
    </select></label>
    {typeLabel === 'bouquet' && !period && <p>Choose Daily, Weekly or Monthly, then select a bouquet.</p>}
    {periods.filter(p => period === 'all' || p.id === period).map(p => {
      const choices = categoryOptions.filter(o => forPeriod(o, p.id));
      return <section className="ut-bundle-group" key={p.id} aria-label={`${p.label} bundles`}>
        <h3>{p.label} {typeLabel === 'bouquet' ? 'bouquets' : 'bundles'}</h3>
        {choices.length === 0 ? <p>No {p.label.toLowerCase()} {typeLabel}s returned for this selection.</p> :
          <div className="ut-bundle-options" role="group" aria-label={`${p.label} available bundles`}>
            {choices.map(o => <button type="button" key={o.bundleId} className="ut-bundle-option"
              aria-pressed={selectedId === o.bundleId} onClick={() => onSelect(o)}>
              <div><small>{title(o.category || '')}</small><strong>{bundleName(o)}</strong>
                {o.description && <small>{o.description}</small>}</div>
              <span>{o.amount.toLocaleString('en-US')} {o.currencyCode}</span>
            </button>)}
          </div>}
      </section>;
    })}
  </div>;
}
