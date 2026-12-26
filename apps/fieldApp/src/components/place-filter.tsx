import { OutletPicker } from './outlet-picker';

/** "Place" above a list of doctors or chemists: all of them, or those sitting at one place. */
export function PlaceFilter({ places, value, onChange }: { places: readonly { id: string; name: string }[]; value: string; onChange: (placeId: string) => void }) {
  const options = [...places].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <OutletPicker
      label="Place"
      searchable
      value={value}
      onChange={onChange}
      options={[{ id: '', name: 'All places' }, ...options.map((p) => ({ id: p.id, name: p.name }))]}
      emptyText="No places yet."
    />
  );
}
