import { useState } from 'react';
import {
  KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView,
  StyleSheet, Switch, Text, TextInput, View,
} from 'react-native';
import { C, F } from '../theme';
import type { Subscription, SubscriptionInput, BillingCycle, SubscriptionStatus } from '../lib/types';
import { CURRENCIES, PAYMENT_METHODS, SWATCHES } from '../lib/types';
import { todayISO } from '../lib/dates';
import { useCategoryStore } from '../store/categories';

const EMPTY: SubscriptionInput = {
  name: '', description: '', category: 'Streaming', cost: 0, currency: 'USD',
  billing_cycle: 'monthly', start_date: todayISO(), end_date: null, last_paid_date: null, email: '',
  payment_method: 'Credit card', website_url: '', auto_renew: true,
  status: 'active', reminder_days: 7, notes: '', color: SWATCHES[0],
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={s.field}>
      <Text style={s.fieldLabel}>{label}</Text>
      {children}
    </View>
  );
}

function Chips<T extends string>({ options, value, onChange }: { options: readonly T[]; value: T; onChange: (v: T) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
      {options.map(o => (
        <Pressable key={o} onPress={() => onChange(o)} style={[s.chip, value === o && s.chipActive]}>
          <Text style={[s.chipText, value === o && s.chipTextActive]}>{o}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

export function SubscriptionForm({
  visible, initial, onSave, onClose,
}: {
  visible: boolean;
  initial: Subscription | null;
  onSave: (input: SubscriptionInput) => Promise<void>;
  onClose: () => void;
}) {
  const [form, setForm] = useState<SubscriptionInput>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openedFor, setOpenedFor] = useState<string | null>('unopened');

  // Re-seed local state each time the modal opens for a different target.
  const openKey = visible ? (initial?.id ?? 'new') : null;
  if (openKey !== openedFor) {
    setOpenedFor(openKey);
    if (openKey) {
      setForm(initial ? { ...initial, cost: Number(initial.cost) } : EMPTY);
      setError(null);
      setSaving(false);
    }
  }

  const set = <K extends keyof SubscriptionInput>(key: K, value: SubscriptionInput[K]) =>
    setForm(f => ({ ...f, [key]: value }));

  const isLifetime = form.billing_cycle === 'lifetime';
  const categoryNames = useCategoryStore(st => st.categories).map(c => c.name);

  const submit = async () => {
    if (!form.name.trim()) { setError('A name is required.'); return; }
    if (!DATE_RE.test(form.start_date)) { setError('Start date must be YYYY-MM-DD.'); return; }
    if (form.end_date && !DATE_RE.test(form.end_date)) { setError('End date must be YYYY-MM-DD.'); return; }
    setSaving(true);
    setError(null);
    try {
      await onSave({
        ...form,
        name: form.name.trim(),
        cost: Number(form.cost) || 0,
        end_date: isLifetime ? null : form.end_date || null,
        auto_renew: isLifetime ? false : form.auto_renew,
      });
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.screen}>
        <View style={s.header}>
          <Text style={s.headerTitle}>
            {initial ? 'Amend ' : 'New '}
            <Text style={s.headerItalic}>entry</Text>
          </Text>
          <Pressable onPress={onClose} style={s.close}><Text style={s.closeText}>×</Text></Pressable>
        </View>

        <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
          <Field label="NAME *">
            <TextInput style={s.input} value={form.name} onChangeText={v => set('name', v)} placeholder="e.g. Netflix" placeholderTextColor={C.inkFaint} />
          </Field>

          <Field label="DESCRIPTION">
            <TextInput style={s.input} value={form.description} onChangeText={v => set('description', v)} placeholder="Plan, seats, who uses it…" placeholderTextColor={C.inkFaint} />
          </Field>

          <Field label="BILLING CYCLE">
            <View style={s.segment}>
              {(['monthly', 'yearly', 'lifetime'] as BillingCycle[]).map(c => (
                <Pressable key={c} onPress={() => set('billing_cycle', c)} style={[s.segmentBtn, form.billing_cycle === c && s.segmentBtnActive]}>
                  <Text style={[s.segmentText, form.billing_cycle === c && s.segmentTextActive]}>{c.toUpperCase()}</Text>
                </Pressable>
              ))}
            </View>
          </Field>

          <Field label="CATEGORY">
            <Chips options={categoryNames} value={form.category} onChange={v => set('category', v)} />
          </Field>

          <View style={s.twoCol}>
            <Field label={isLifetime ? 'ONE-TIME PRICE' : 'COST PER CYCLE'}>
              <TextInput
                style={s.input} keyboardType="decimal-pad"
                value={String(form.cost)} onChangeText={v => set('cost', Number(v.replace(',', '.')) || 0)}
              />
            </Field>
            <Field label="REMIND (DAYS BEFORE)">
              <TextInput
                style={s.input} keyboardType="number-pad"
                value={String(form.reminder_days)} onChangeText={v => set('reminder_days', Number(v) || 0)}
              />
            </Field>
          </View>

          <Field label="CURRENCY">
            <Chips options={CURRENCIES} value={form.currency as typeof CURRENCIES[number]} onChange={v => set('currency', v)} />
          </Field>

          <View style={s.twoCol}>
            <Field label={isLifetime ? 'PURCHASE DATE' : 'START DATE'}>
              <TextInput style={s.input} value={form.start_date} onChangeText={v => set('start_date', v)} placeholder="YYYY-MM-DD" placeholderTextColor={C.inkFaint} />
            </Field>
            <Field label="END DATE">
              <TextInput
                style={[s.input, isLifetime && { opacity: 0.4 }]} editable={!isLifetime}
                value={form.end_date ?? ''} onChangeText={v => set('end_date', v || null)}
                placeholder={isLifetime ? 'never' : 'YYYY-MM-DD'} placeholderTextColor={C.inkFaint}
              />
            </Field>
          </View>

          <Field label="SUBSCRIPTION EMAIL">
            <TextInput
              style={s.input} value={form.email} onChangeText={v => set('email', v)}
              placeholder="account@example.com" placeholderTextColor={C.inkFaint}
              autoCapitalize="none" keyboardType="email-address"
            />
          </Field>

          <Field label="PAYMENT METHOD">
            <Chips options={PAYMENT_METHODS} value={form.payment_method as typeof PAYMENT_METHODS[number]} onChange={v => set('payment_method', v)} />
          </Field>

          <Field label="WEBSITE">
            <TextInput style={s.input} value={form.website_url} onChangeText={v => set('website_url', v)} placeholder="https://…" placeholderTextColor={C.inkFaint} autoCapitalize="none" keyboardType="url" />
          </Field>

          <Field label="STATUS">
            <View style={s.segment}>
              {(['active', 'paused', 'cancelled'] as SubscriptionStatus[]).map(st => (
                <Pressable key={st} onPress={() => set('status', st)} style={[s.segmentBtn, form.status === st && s.segmentBtnActive]}>
                  <Text style={[s.segmentText, form.status === st && s.segmentTextActive]}>{st.toUpperCase()}</Text>
                </Pressable>
              ))}
            </View>
          </Field>

          {!isLifetime && (
            <View style={s.switchRow}>
              <Switch value={form.auto_renew} onValueChange={v => set('auto_renew', v)} trackColor={{ true: C.vermillion }} />
              <Text style={s.switchLabel}>Auto-renews until cancelled</Text>
            </View>
          )}

          <Field label="COLOR TAG">
            <View style={s.swatches}>
              {SWATCHES.map(col => (
                <Pressable
                  key={col} onPress={() => set('color', col)}
                  style={[s.swatch, { backgroundColor: col }, form.color === col && s.swatchActive]}
                />
              ))}
            </View>
          </Field>

          <Field label="NOTES">
            <TextInput
              style={[s.input, s.textarea]} multiline value={form.notes}
              onChangeText={v => set('notes', v)}
              placeholder="Cancellation link, shared account details…" placeholderTextColor={C.inkFaint}
            />
          </Field>

          {error && <Text style={s.error}>{error}</Text>}
        </ScrollView>

        <View style={s.footer}>
          <Pressable onPress={onClose} style={s.cancelBtn}>
            <Text style={s.cancelText}>CANCEL</Text>
          </Pressable>
          <Pressable onPress={submit} disabled={saving} style={[s.saveBtn, saving && { opacity: 0.5 }]}>
            <Text style={s.saveText}>{saving ? 'RECORDING…' : initial ? 'SAVE ENTRY' : 'RECORD ENTRY'}</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.paper },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderBottomWidth: 2, borderColor: C.ink, paddingHorizontal: 16, paddingTop: 56, paddingBottom: 12,
  },
  headerTitle: { fontFamily: F.display, fontSize: 24, color: C.ink },
  headerItalic: { fontFamily: F.displayLightItalic },
  close: { width: 34, height: 34, borderWidth: 1.5, borderColor: C.ink, alignItems: 'center', justifyContent: 'center' },
  closeText: { fontFamily: F.mono, fontSize: 20, color: C.ink, lineHeight: 22 },
  body: { padding: 16, gap: 14, paddingBottom: 32 },
  field: { gap: 6 },
  fieldLabel: { fontFamily: F.monoSemi, fontSize: 9, letterSpacing: 2, color: C.inkSoft },
  input: {
    borderWidth: 2, borderColor: C.ink, backgroundColor: C.card,
    paddingHorizontal: 12, paddingVertical: 9, fontFamily: F.mono, fontSize: 14, color: C.ink,
  },
  textarea: { minHeight: 72, textAlignVertical: 'top' },
  twoCol: { flexDirection: 'row', gap: 10 },
  segment: { flexDirection: 'row', borderWidth: 2, borderColor: C.ink, backgroundColor: C.card },
  segmentBtn: { flex: 1, paddingVertical: 9, alignItems: 'center' },
  segmentBtnActive: { backgroundColor: C.ink },
  segmentText: { fontFamily: F.monoSemi, fontSize: 10, letterSpacing: 1, color: C.inkSoft },
  segmentTextActive: { color: C.paper },
  chips: { gap: 6 },
  chip: { borderWidth: 1.5, borderColor: C.ink, backgroundColor: C.card, paddingHorizontal: 10, paddingVertical: 7 },
  chipActive: { backgroundColor: C.ink },
  chipText: { fontFamily: F.monoMedium, fontSize: 11, color: C.inkSoft },
  chipTextActive: { color: C.paper },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  switchLabel: { fontFamily: F.mono, fontSize: 13, color: C.ink, flex: 1 },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  swatch: { width: 34, height: 34 },
  swatchActive: { borderWidth: 3, borderColor: C.ink },
  error: { fontFamily: F.monoMedium, fontSize: 12, color: C.vermillionDeep, backgroundColor: 'rgba(217,79,43,0.1)', padding: 10 },
  footer: {
    flexDirection: 'row', gap: 10, padding: 16, paddingBottom: 28,
    borderTopWidth: 2, borderColor: C.ink, backgroundColor: C.paper,
  },
  cancelBtn: { flex: 1, borderWidth: 2, borderColor: C.ink, paddingVertical: 12, alignItems: 'center' },
  cancelText: { fontFamily: F.monoSemi, fontSize: 12, letterSpacing: 2, color: C.ink },
  saveBtn: { flex: 2, borderWidth: 2, borderColor: C.ink, backgroundColor: C.ink, paddingVertical: 12, alignItems: 'center' },
  saveText: { fontFamily: F.monoSemi, fontSize: 12, letterSpacing: 2, color: C.paper },
});
