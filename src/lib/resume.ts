import AsyncStorage from '@react-native-async-storage/async-storage';

// Where the author last was in a project: the section and the paragraph at the top of the screen.
export type Spot = { section: string; para: string | null };

const key = (projectId: string) => `soulwrite:spot:${projectId}`;

export async function loadSpot(projectId: string): Promise<Spot | null> {
  try {
    const raw = await AsyncStorage.getItem(key(projectId));
    return raw ? (JSON.parse(raw) as Spot) : null;
  } catch {
    return null;
  }
}

export function saveSpot(projectId: string, spot: Spot) {
  AsyncStorage.setItem(key(projectId), JSON.stringify(spot)).catch(() => {});
}
