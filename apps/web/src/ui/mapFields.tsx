import { MAX_MAP_SIDE, MIN_MAP_SIDE } from '../editor/draft';
import { ruleset } from '../session/game';

/** Form fields the new map form and the map settings share. */

interface SizeFieldsProps {
  /** As typed; the browser checks them against the limits when the form is sent. */
  readonly width: string;
  readonly height: string;
  readonly onWidth: (value: string) => void;
  readonly onHeight: (value: string) => void;
}

export function SizeFields({ width, height, onWidth, onHeight }: SizeFieldsProps) {
  const limits = { type: 'number', min: MIN_MAP_SIDE, max: MAX_MAP_SIDE, step: 1, required: true };
  return (
    <>
      <label className="field field-number">
        <span>Width</span>
        <input {...limits} value={width} onChange={(event) => onWidth(event.currentTarget.value)} />
      </label>
      <label className="field field-number">
        <span>Height</span>
        <input
          {...limits}
          value={height}
          onChange={(event) => onHeight(event.currentTarget.value)}
        />
      </label>
    </>
  );
}

interface FillFieldProps {
  readonly label: string;
  /** Terrain ID. */
  readonly value: string;
  readonly onChange: (terrain: string) => void;
}

/** Picks the terrain that new tiles are made of: any but buildings. */
export function FillField({ label, value, onChange }: FillFieldProps) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.currentTarget.value)}>
        {ruleset.terrain
          .filter((terrain) => !terrain.isProperty)
          .map((terrain) => (
            <option key={terrain.id} value={terrain.id}>
              {terrain.name}
            </option>
          ))}
      </select>
    </label>
  );
}
