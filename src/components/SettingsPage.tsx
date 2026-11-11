import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { C, F } from '../theme';
import { useCategoryStore } from '../store/categories';
import { useSubscriptionStore } from '../store/subscriptions';
import { usePreferencesStore } from '../store/preferences';

// Account section (name / password) is omitted until the mobile app has sign-in.

export function SettingsPage() {
  const { categories, add, rename, remove } = useCategoryStore();
  const subscriptions = useSubscriptionStore(st => st.subscriptions);
  const deleteHistoryWithSubscription = usePreferencesStore(st => st.deleteHistoryWithSubscription);
  const setDeleteHistoryWithSubscription = usePreferencesStore(st => st.setDeleteHistoryWithSubscription);

  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const usageCount = (name: string) => subscriptions.filter(x => x.category === name).length;

  const run = async (action: () => Promise<void>, fallbackError?: string) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError((err as Error).message || fallbackError || 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  const submitAdd = () => {
    const name = newName.trim();
    if (!name) return;
    void run(async () => { await add(name); setNewName(''); });
  };

  const startEdit = (id: string, name: string) => {
    setEditingId(id);
    setEditingName(name);
    setError(null);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditingName('');
  };

  const submitEdit = () => {
    const name = editingName.trim();
    if (!name || !editingId) return;
    const id = editingId;
    void run(async () => { await rename(id, name); cancelEdit(); });
  };

  const confirmDelete = (id: string, name: string) => {
    Alert.alert('Delete category', `Delete "${name}"?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { void run(() => remove(id), `Could not delete "${name}".`); } },
    ]);
  };

  return (
    <View style={{ gap: 12 }}>
      <View style={s.card}>
        <Text style={s.heading}>CATEGORIES</Text>

        {categories.map(c => {
          const inUse = usageCount(c.name);
          const isEditing = editingId === c.id;
          return (
            <View key={c.id} style={s.item}>
              {isEditing ? (
                <View style={s.editRow}>
                  <TextInput
                    autoFocus
                    value={editingName}
                    onChangeText={setEditingName}
                    onSubmitEditing={submitEdit}
                    style={[s.input, { flex: 1 }]}
                    accessibilityLabel={`Rename ${c.name}`}
                  />
                  <Pressable disabled={busy} onPress={submitEdit} style={[s.btn, s.btnPrimary, busy && s.disabled]}>
                    <Text style={[s.btnText, { color: C.paper }]}>SAVE</Text>
                  </Pressable>
                  <Pressable onPress={cancelEdit} style={s.btn}>
                    <Text style={s.btnText}>CANCEL</Text>
                  </Pressable>
                </View>
              ) : (
                <>
                  <View style={{ flex: 1 }}>
                    <Text style={s.name}>{c.name}</Text>
                    <Text style={s.usage}>
                      {inUse === 0 ? 'UNUSED' : `${inUse} SUBSCRIPTION${inUse === 1 ? '' : 'S'}`}
                    </Text>
                  </View>
                  <Pressable onPress={() => startEdit(c.id, c.name)} style={s.btn} accessibilityLabel={`Edit ${c.name}`}>
                    <Text style={s.btnText}>EDIT</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => confirmDelete(c.id, c.name)}
                    disabled={inUse > 0 || busy}
                    style={[s.btn, (inUse > 0 || busy) && s.disabled]}
                    accessibilityLabel={inUse > 0 ? `${c.name} is in use by ${inUse} subscription(s) — reassign them first` : `Delete ${c.name}`}
                  >
                    <Text style={s.btnText}>DELETE</Text>
                  </Pressable>
                </>
              )}
            </View>
          );
        })}
        {categories.length === 0 && <Text style={s.none}>No categories yet.</Text>}

        <View style={s.addRow}>
          <TextInput
            value={newName}
            onChangeText={setNewName}
            onSubmitEditing={submitAdd}
            placeholder="New category name…"
            placeholderTextColor={C.inkFaint}
            style={[s.input, { flex: 1 }]}
          />
          <Pressable
            disabled={busy || !newName.trim()}
            onPress={submitAdd}
            style={[s.btn, s.btnPrimary, s.btnLarge, (busy || !newName.trim()) && s.disabled]}
          >
            <Text style={[s.btnText, { color: C.paper }]}>ADD</Text>
          </Pressable>
        </View>

        {error && <Text style={s.error}>{error}</Text>}
      </View>

      <View style={s.card}>
        <Text style={s.heading}>DELETING SUBSCRIPTIONS</Text>
        <View style={s.switchRow}>
          <Switch
            value={deleteHistoryWithSubscription}
            onValueChange={setDeleteHistoryWithSubscription}
            trackColor={{ true: C.vermillion }}
          />
          <Text style={s.switchLabel}>Delete all payment history when a subscription is deleted</Text>
        </View>
        <Text style={s.help}>
          By default, deleting a subscription keeps its payment history on the History tab as a record of
          what was actually paid. Turn this on if you'd rather have deleting a subscription wipe its history
          too. With it on, deleting from the Ledger will ask you to confirm before erasing both — this
          can't be undone.
        </Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderWidth: 2, borderColor: C.ink, backgroundColor: C.card, padding: 14 },
  heading: { fontFamily: F.monoSemi, fontSize: 9, letterSpacing: 3, color: C.inkSoft, marginBottom: 6 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, borderBottomWidth: 1, borderColor: C.line },
  editRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { fontFamily: F.mono, fontSize: 14, color: C.ink },
  usage: { fontFamily: F.mono, fontSize: 9, letterSpacing: 1.5, color: C.inkFaint, marginTop: 2 },
  none: { fontFamily: F.mono, fontSize: 12, color: C.inkFaint, textAlign: 'center', paddingVertical: 20 },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 2, borderColor: C.ink, marginTop: 12, paddingTop: 12 },
  input: {
    borderWidth: 2, borderColor: C.ink, backgroundColor: C.paper,
    paddingHorizontal: 10, paddingVertical: 7, fontFamily: F.mono, fontSize: 13, color: C.ink,
  },
  btn: { borderWidth: 2, borderColor: C.ink, paddingHorizontal: 8, paddingVertical: 5 },
  btnLarge: { paddingHorizontal: 14, paddingVertical: 9 },
  btnPrimary: { backgroundColor: C.ink },
  btnText: { fontFamily: F.monoSemi, fontSize: 9, letterSpacing: 1.5, color: C.ink },
  disabled: { opacity: 0.3 },
  error: { fontFamily: F.monoMedium, fontSize: 12, color: C.vermillionDeep, backgroundColor: 'rgba(217,79,43,0.1)', borderWidth: 2, borderColor: C.vermillion, padding: 10, marginTop: 12 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6 },
  switchLabel: { fontFamily: F.mono, fontSize: 13, color: C.ink, flex: 1 },
  help: { fontFamily: F.mono, fontSize: 11, lineHeight: 17, color: C.inkSoft, marginTop: 10 },
});
