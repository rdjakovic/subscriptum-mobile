// In-memory stand-in for @react-native-async-storage/async-storage under
// Vitest's node environment (the real module needs the React Native runtime).
const store = new Map<string, string>();

const AsyncStorage = {
  getItem: async (key: string) => store.get(key) ?? null,
  setItem: async (key: string, value: string) => { store.set(key, value); },
  removeItem: async (key: string) => { store.delete(key); },
  clear: async () => { store.clear(); },
};

export default AsyncStorage;
