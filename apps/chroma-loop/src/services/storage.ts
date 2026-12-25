import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = '@chromaloop/progress/v1';

export interface SavedProgress {
  currentLevel: number;
  highestUnlockedLevel: number;
  bestMovesByLevel: Record<number, number>;
  bestStarsByLevel: Record<number, number>;
  bestTimeMsByLevel: Record<number, number>;
  perfectLevels: Record<number, boolean>;
  soundEnabled: boolean;
  hapticsEnabled: boolean;
}

export const DEFAULT_PROGRESS: SavedProgress = {
  currentLevel: 1,
  highestUnlockedLevel: 1,
  bestMovesByLevel: {},
  bestStarsByLevel: {},
  bestTimeMsByLevel: {},
  perfectLevels: {},
  soundEnabled: true,
  hapticsEnabled: true,
};

export async function loadProgress(): Promise<SavedProgress> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PROGRESS };
    const parsed = JSON.parse(raw) as Partial<SavedProgress>;
    return {
      currentLevel:
        typeof parsed.currentLevel === 'number' && parsed.currentLevel >= 1
          ? parsed.currentLevel
          : 1,
      highestUnlockedLevel:
        typeof parsed.highestUnlockedLevel === 'number' &&
        parsed.highestUnlockedLevel >= 1
          ? parsed.highestUnlockedLevel
          : 1,
      bestMovesByLevel: parsed.bestMovesByLevel ?? {},
      bestStarsByLevel: parsed.bestStarsByLevel ?? {},
      bestTimeMsByLevel: parsed.bestTimeMsByLevel ?? {},
      perfectLevels: parsed.perfectLevels ?? {},
      soundEnabled: parsed.soundEnabled ?? true,
      hapticsEnabled: parsed.hapticsEnabled ?? true,
    };
  } catch {
    return { ...DEFAULT_PROGRESS };
  }
}

export async function saveProgress(progress: SavedProgress): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Non-fatal persistence error
  }
}
