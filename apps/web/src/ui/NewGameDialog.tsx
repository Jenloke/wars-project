import { commanderProfile, maps } from '@tactics/content';
import type { ControllerKind, MapData } from '@tactics/engine';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { draftToMap } from '../editor/draft';
import { useEditorStore } from '../editor/editorStore';
import { closeDialog } from '../input/interaction';
import { isPlayerMapId } from '../saves/mapStore';
import { armiesFor, portraitOf } from '../session/armies';
import {
  DEFAULT_STYLE_CHOICE,
  resolveStyle,
  STYLE_CHOICES,
  SURPRISE_STYLE,
} from '../session/playstyles';
import {
  COMMANDER_CHOICES,
  DEFAULT_SEATS,
  defaultCommanders,
  ruleset,
  session,
  startNewGame,
  startPlaytest,
  syncPlayerMaps,
} from '../session/game';
import { armyStyle } from './armyStyle';
import { CommanderDetails, summaryOf } from './CommanderDetails';
import { confirmReplace } from './confirmReplace';
import type { IconName } from './icons';
import { Portrait } from './Portrait';
import { Icon } from './SpriteSvg';

/** Who can play a seat from this screen. Network play adds remote seats later. */
type Seat = Extract<ControllerKind, 'local' | 'ai'>;

const SEAT_LABELS: Readonly<Record<Seat, string>> = { local: 'Human', ai: 'Computer' };
const SEAT_ICONS: Readonly<Record<Seat, IconName>> = { local: 'human', ai: 'computer' };
const SEAT_KINDS: readonly Seat[] = ['local', 'ai'];

/** The default commander may lead any number of sides; the others one each. */
const SHAREABLE = ruleset.commanders[0]!.id;

function commanderIndex(id: string): number {
  return ruleset.commanders.findIndex((commander) => commander.id === id);
}

/** Seats for a map: the current game's choices when they fit, else you against the computer. */
function initialSeats(playerCount: number): Seat[] {
  const current = session.setup.players.map((player) => player.controller);
  const previous = current.length === playerCount ? current : DEFAULT_SEATS;
  return Array.from({ length: playerCount }, (_unused, i) => {
    const kind = previous[i] ?? (i === 0 ? 'local' : 'ai');
    return kind === 'ai' ? 'ai' : 'local';
  });
}

/** Playstyle choices for a map: the current game's when they fit, else the default for each. */
function initialStyles(playerCount: number): string[] {
  const current = session.setup.players;
  const known = (id: string | undefined) => STYLE_CHOICES.some((choice) => choice.id === id);
  return Array.from({ length: playerCount }, (_unused, i) => {
    const style = current.length === playerCount ? current[i]?.aiStyle : undefined;
    return known(style) ? style! : DEFAULT_STYLE_CHOICE;
  });
}

function choiceOf(id: string) {
  return STYLE_CHOICES.find((choice) => choice.id === id) ?? STYLE_CHOICES[0]!;
}

/** Commanders for a map: the current game's when they fit, else a different one per side. */
function initialCommanders(playerCount: number): string[] {
  const current = session.setup.players.map((player) => player.commander ?? SHAREABLE);
  const fits =
    current.length === playerCount &&
    current.every(
      (id, i) => COMMANDER_CHOICES.includes(id) && (id === SHAREABLE || current.indexOf(id) === i),
    );
  return fits ? current : defaultCommanders(playerCount);
}

function describeSeats(seats: readonly Seat[], styles: readonly string[]): string {
  const people = seats.filter((seat) => seat === 'local').length;
  if (people === 0) return 'The computer plays every side. Sit back and watch.';
  if (people === seats.length) return 'Everyone takes turns on this device.';
  const computers = seats.flatMap((seat, i) => (seat === 'ai' ? [styles[i]!] : []));
  const style =
    computers.length === 1 && computers[0] !== SURPRISE_STYLE
      ? `, playing ${choiceOf(computers[0]!).name.toLowerCase()}`
      : '';
  if (people === 1) return `You against the computer${style}.`;
  return `${people} people on this device against the computer${style}.`;
}

function MapOptions({ options }: { options: readonly MapData[] }) {
  return options.map((option) => (
    <option key={option.id} value={option.id}>
      {option.name} · {option.width}×{option.height} · {option.players.length} players
    </option>
  ));
}

/** Sets up a new game on any shipped map, or any of the player's that can be played. */
export function NewGameDialog() {
  const [available] = useState(() => {
    syncPlayerMaps(); // maps may have been made, changed or deleted since
    return maps.list();
  });
  return <SetupDialog kind="newGame" available={available} />;
}

/** Sets up a playtest of the map open in the editor. */
export function PlaytestDialog() {
  const [available] = useState(() => [draftToMap(useEditorStore.getState().draft, ruleset)]);
  return <SetupDialog kind="playtest" available={available} />;
}

interface SetupDialogProps {
  readonly kind: 'newGame' | 'playtest';
  /** Maps to choose from; with a playtest, the one being tested. */
  readonly available: readonly MapData[];
}

/**
 * Sets up a game: the map, who plays each side (and, for the computer, in
 * which playstyle), and the commander leading it. A side's army and colours
 * follow its commander. A native modal `<dialog>`, like the save dialog.
 */
function SetupDialog({ kind, available }: SetupDialogProps) {
  const playtest = kind === 'playtest';
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [mapId, setMapId] = useState(() =>
    available.some((map) => map.id === session.map.id) ? session.map.id : available[0]!.id,
  );
  const mapOf = (id: string) => available.find((map) => map.id === id)!;
  const map = mapOf(mapId);
  const own = available.filter((option) => isPlayerMapId(option.id));
  const [seats, setSeats] = useState<Seat[]>(() => initialSeats(map.players.length));
  const [commanders, setCommanders] = useState<string[]>(() =>
    initialCommanders(map.players.length),
  );
  const [styles, setStyles] = useState<string[]>(() => initialStyles(map.players.length));
  const [editing, setEditing] = useState(0);
  const armies = armiesFor(ruleset, commanders.map(commanderIndex));
  const editingArmy = armies[editing]!;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog !== null && !dialog.open) dialog.showModal();
  }, []);

  const close = () => dialogRef.current?.close();

  const chooseMap = (id: string) => {
    const count = mapOf(id).players.length;
    setMapId(id);
    setSeats(initialSeats(count));
    setCommanders(initialCommanders(count));
    setStyles(initialStyles(count));
    setEditing(0);
  };

  const chooseSeat = (index: number, seat: Seat) => {
    setSeats((current) => current.map((value, i) => (i === index ? seat : value)));
  };

  const chooseStyle = (index: number, style: string) => {
    setStyles((current) => current.map((value, i) => (i === index ? style : value)));
  };

  const chooseCommander = (id: string) => {
    setCommanders((current) => current.map((value, i) => (i === editing ? id : value)));
  };

  /** Colours the side being edited would play in under commander `id`. */
  const rampIfChosen = (id: string) => {
    const trial = commanders.map((value, i) => commanderIndex(i === editing ? id : value));
    return armiesFor(ruleset, trial)[editing]!.ramp;
  };

  /** The side already led by `id`, other than the one being edited, or -1. */
  const takenBy = (id: string) =>
    id === SHAREABLE ? -1 : commanders.findIndex((value, i) => i !== editing && value === id);

  const start = (event: FormEvent) => {
    event.preventDefault();
    if (!confirmReplace()) return;
    const chosen = styles.map((choice) => resolveStyle(choice));
    if (playtest) startPlaytest(map, seats, commanders, chosen);
    else startNewGame(seats, mapId, commanders, chosen);
    close();
  };

  return (
    <dialog
      ref={dialogRef}
      className="game-dialog new-game-dialog"
      aria-labelledby="new-game-title"
      onClose={() => closeDialog(kind)}
    >
      <header className="dialog-header">
        <h2 id="new-game-title">{playtest ? `Playtest ${map.name}` : 'New game'}</h2>
        <button type="button" className="icon-button" onClick={close} aria-label="Close">
          <Icon name="close" mono />
        </button>
      </header>

      <form onSubmit={start}>
        <div className="dialog-body">
          {playtest ? (
            <p className="dialog-lead muted">
              A game on the map as it stands. It is not autosaved, and leaving it brings you back to
              the editor.
            </p>
          ) : (
            <label className="field">
              <span>Map</span>
              <select value={mapId} onChange={(event) => chooseMap(event.currentTarget.value)}>
                <MapOptions options={available.filter((option) => !own.includes(option))} />
                {own.length > 0 && (
                  <optgroup label="Your maps">
                    <MapOptions options={own} />
                  </optgroup>
                )}
              </select>
            </label>
          )}

          <fieldset className="seats">
            <legend>Sides</legend>
            {seats.map((seat, index) => {
              const army = armies[index]!;
              const labelId = `seat-${index}-name`;
              const styleId = `seat-${index}-style`;
              const style = choiceOf(styles[index]!);
              return (
                <div
                  key={index}
                  className={index === editing ? 'seat editing' : 'seat'}
                  style={{ borderColor: index === editing ? army.color : undefined }}
                >
                  <button
                    type="button"
                    className="seat-commander"
                    aria-pressed={index === editing}
                    onClick={() => setEditing(index)}
                  >
                    <Portrait sprite={army.portrait} ramp={army.ramp} size={40} />
                    <span className="seat-names" id={labelId}>
                      <strong className="army-ink" style={armyStyle(army.color)}>
                        {army.name}
                      </strong>
                      <span className="muted">
                        {army.commanderName}
                        {index === 0 && ' · moves first'}
                      </span>
                    </span>
                  </button>
                  <div className="segmented" role="radiogroup" aria-labelledby={labelId}>
                    {SEAT_KINDS.map((kind) => (
                      <label key={kind} className="segment">
                        <input
                          type="radio"
                          name={`seat-${index}`}
                          value={kind}
                          checked={seat === kind}
                          onChange={() => chooseSeat(index, kind)}
                        />
                        <span>
                          <Icon name={SEAT_ICONS[kind]} mono />
                          {SEAT_LABELS[kind]}
                        </span>
                      </label>
                    ))}
                  </div>
                  {seat === 'ai' && (
                    <div className="seat-style">
                      <label htmlFor={styleId}>Playstyle</label>
                      <select
                        id={styleId}
                        value={style.id}
                        aria-describedby={`${styleId}-summary`}
                        onChange={(event) => chooseStyle(index, event.currentTarget.value)}
                      >
                        {STYLE_CHOICES.map((choice) => (
                          <option key={choice.id} value={choice.id}>
                            {choice.name}
                          </option>
                        ))}
                      </select>
                      <span id={`${styleId}-summary`} className="seat-style-summary muted">
                        {style.summary}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </fieldset>

          <section className="roster" aria-labelledby="roster-title">
            <h3 id="roster-title" className="roster-title">
              Commander for{' '}
              <span className="army-ink" style={armyStyle(editingArmy.color)}>
                {editingArmy.name}
              </span>
            </h3>
            <div className="roster-grid" role="radiogroup" aria-labelledby="roster-title">
              {COMMANDER_CHOICES.map((id) => {
                const taken = takenBy(id);
                const chosen = commanders[editing] === id;
                const ramp = commanderProfile(id).colors ?? rampIfChosen(id);
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={chosen}
                    className="roster-choice"
                    style={chosen ? { borderColor: ramp[1] } : undefined}
                    disabled={taken >= 0}
                    title={taken >= 0 ? `Leading ${armies[taken]!.name}` : undefined}
                    onClick={() => chooseCommander(id)}
                  >
                    <Portrait sprite={portraitOf(id)} ramp={ramp} size={56} />
                    <span className="roster-name">{summaryOf(id).name}</span>
                    {taken >= 0 && <span className="badge">Side {taken + 1}</span>}
                  </button>
                );
              })}
            </div>
            <CommanderDetails
              commander={commanders[editing]!}
              army={editingArmy.name}
              color={editingArmy.color}
            />
          </section>

          <p className="dialog-status" role="status">
            {describeSeats(seats, styles)}
          </p>
        </div>

        <footer className="dialog-footer">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button type="submit" className="primary with-icon">
            <Icon name="newGame" mono />
            Start
          </button>
        </footer>
      </form>
    </dialog>
  );
}
