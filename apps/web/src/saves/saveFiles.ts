import { SaveError, type SaveData } from '@tactics/engine';

/** Larger files are refused before reading. Real saves and maps are far smaller. */
export const MAX_FILE_BYTES = 8 * 1024 * 1024;

/** A descriptive file name such as `twinFords-day-4-2026-11-12.json`. */
export function saveFileName(save: SaveData): string {
  const date = save.savedAt.slice(0, 10);
  return `${save.map.id}-day-${save.state.day}${date === '' ? '' : `-${date}`}.json`;
}

/** Offers a save to the player as a downloaded JSON file. Returns the file name. */
export function downloadSave(save: SaveData): string {
  const name = saveFileName(save);
  downloadText(name, JSON.stringify(save), 'application/json');
  return name;
}

/** Offers `text` to the player as a downloaded file called `name`. */
export function downloadText(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // The download has started by now; the delay only covers slower browsers.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Reads a file the player picked, refusing anything too large to be `what`, such as "a save". */
export async function readTextFile(file: File, what: string): Promise<string> {
  if (file.size > MAX_FILE_BYTES) {
    const megabytes = (file.size / (1024 * 1024)).toFixed(1);
    throw new SaveError(
      'malformed',
      `"${file.name}" is too large to be ${what} (${megabytes} MB).`,
    );
  }
  return file.text();
}
