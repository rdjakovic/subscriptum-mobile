import { useState } from 'react';
import {
  KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView,
  StyleSheet, Switch, Text, TextInput, View,
} from 'react-native';
import { C, F } from '../theme';
import type { Subscription, SubscriptionInput, BillingCycle, SubscriptionStatus } from '../lib/types';
import { CURRENCIES, PAYMENT_METHODS, SWATCHES } from '../lib/types';
import { isValid, parseISO } from 'date-fns';
import { fmtDate, fmtMoney, todayISO, trialEndDate, trialPresetOf, promoEndDate, promoPresetOf } from '../lib/dates';
import type { TrialPreset, PromoPreset } from '../lib/dates';
import { useCategoryStore } from '../store/categories';
import { useSubscriptionStore } from '../store/subscriptions';

type OfferMode = 'none' | 'trial' | 'promo';

const OFFER_MODES: { value: OfferMode; label: string }[] = [
  { value: 'none', label: 'NONE' },
  { value: 'trial', label: 'FREE TRIAL' },
  { value: 'promo', label: 'PROMOTION' },
];

const TRIAL_OPTIONS: { value: Exclude<TrialPreset, 'none'>; label: string }[] = [
  { value: '7d', label: '7 DAYS' },
  { value: '1m', label: '1 MONTH' },
  { value: 'custom', label: 'CUSTOM' },
];

const MONTHLY_PROMO_OPTIONS: { value: Exclude<PromoPreset, 'none'>; label: string }[] = [
  { value: '1m', label: '1 MO' },
  { value: '3m', label: '3 MO' },
  { value: '6m', label: '6 MO' },
  { value: '1y', label: '1 YR' },
  { value: 'custom', label: 'CUSTOM' },
];

const YEARLY_PROMO_OPTIONS: { value: Exclude<PromoPreset, 'none'>; label: string }[] = [
  { value: '1y', label: '1 YEAR' },
  { value: 'custom', label: 'CUSTOM' },
];

const EMPTY: SubscriptionInput = {
  name: '', description: '', category: 'Streaming', cost: 0, currency: 'USD',
  billing_cycle: 'monthly', start_date: todayISO(), trial_start_date: null, promo_cost: null, promo_end_date: null, end_date: null, last_paid_date: null, email: '',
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
  const [offerMode, setOfferMode] = useState<OfferMode>('none');
  const [trialPreset, setTrialPreset] = useState<Exclude<TrialPreset, 'none'>>('7d');
  const [customDays, setCustomDays] = useState('');
  const [promoPreset, setPromoPreset] = useState<Exclude<PromoPreset, 'none'>>('3m');
  const [promoCost, setPromoCost] = useState('');
  const [customPromo, setCustomPromo] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openedFor, setOpenedFor] = useState<string | null>('unopened');
  const paidCycles = useSubscriptionStore(st => st.paidCycles);

  // Re-seed local state each time the modal opens for a different target.
  // In the form, "Start date" is the day you signed up — the trial start when
  // there is one. On save it's split back into trial_start_date + start_date
  // (first paid day), which is what all the billing logic counts from.
  const openKey = visible ? (initial?.id ?? 'new') : null;
  if (openKey !== openedFor) {
    setOpenedFor(openKey);
    if (openKey) {
      setForm(initial ? { ...initial, cost: Number(initial.cost), start_date: initial.trial_start_date ?? initial.start_date } : EMPTY);
      const trial = initial ? trialPresetOf(initial) : { preset: 'none' as TrialPreset, days: 0 };
      const promo = initial ? promoPresetOf(initial) : { preset: 'none' as PromoPreset, months: 0 };
      setOfferMode(trial.preset !== 'none' ? 'trial' : promo.preset !== 'none' ? 'promo' : 'none');
      setTrialPreset(trial.preset === 'none' ? '7d' : trial.preset);
      setCustomDays(trial.preset === 'custom' ? String(trial.days) : '');
      setPromoPreset(
        promo.preset === 'none'
          ? (initial?.billing_cycle === 'yearly' ? '1y' : '3m')
          : promo.preset,
      );
      setPromoCost(initial?.promo_cost != null ? String(initial.promo_cost) : '');
      if (promo.preset !== 'custom') {
        setCustomPromo('');
      } else if (initial?.billing_cycle === 'yearly' && promo.months % 12 === 0) {
        setCustomPromo(String(promo.months / 12));
      } else {
        setCustomPromo(String(promo.months));
      }
      setError(null);
      setSaving(false);
    }
  }

  const set = <K extends keyof SubscriptionInput>(key: K, value: SubscriptionInput[K]) =>
    setForm(f => ({ ...f, [key]: value }));

  const isLifetime = form.billing_cycle === 'lifetime';
  const isYearly = form.billing_cycle === 'yearly';
  const hasTrial = !isLifetime && offerMode === 'trial';
  const hasPromo = !isLifetime && offerMode === 'promo';
  const categoryNames = useCategoryStore(st => st.categories).map(c => c.name);

  // isValid: "2026-02-31" passes DATE_RE but isn't a date, and format() would throw on it mid-render.
  const startDateValid = DATE_RE.test(form.start_date) && isValid(parseISO(form.start_date));

  const customDaysNum = Number(customDays);
  const customDaysValid = /^\d+$/.test(customDays) && customDaysNum >= 1 && customDaysNum <= 365;
  // First paid day; null while the start date or custom length is still invalid.
  const billingStart = !hasTrial
    ? form.start_date
    : !startDateValid || (trialPreset === 'custom' && !customDaysValid)
      ? null
      : trialEndDate(form.start_date, trialPreset, customDaysNum);

  const effectivePromoPreset: Exclude<PromoPreset, 'none'> =
    isYearly && promoPreset !== 'custom' ? '1y' : promoPreset;
  const promoCostTrim = promoCost.trim().replace(',', '.');
  const promoCostNum = promoCostTrim === '' ? NaN : Number(promoCostTrim);
  const promoCostValid = Number.isFinite(promoCostNum) && promoCostNum >= 0;
  const customPromoNum = Number(customPromo);
  const maxCustomPromo = isYearly ? 10 : 60;
  const customPromoValid = /^\d+$/.test(customPromo) && customPromoNum >= 1 && customPromoNum <= maxCustomPromo;
  const customPromoMonths = isYearly ? customPromoNum * 12 : customPromoNum;
  const computedPromoEnd = !hasPromo
    ? null
    : !startDateValid || (effectivePromoPreset === 'custom' && !customPromoValid)
      ? null
      : promoEndDate(form.start_date, effectivePromoPreset, customPromoMonths);

  // Moving the billing start shifts every cycle, so existing payment records
  // (keyed by cycle start) may stop lining up with a cycle.
  const historyCount = initial ? [...paidCycles.keys()].filter(k => k.startsWith(`${initial.id}:`)).length : 0;
  const shiftsHistory = initial !== null && historyCount > 0 && billingStart !== null && billingStart !== initial.start_date;

  const submit = async () => {
    if (!form.name.trim()) { setError('A name is required.'); return; }
    if (!startDateValid) { setError('Start date must be a real date, YYYY-MM-DD.'); return; }
    if (form.end_date && (!DATE_RE.test(form.end_date) || !isValid(parseISO(form.end_date)))) {
      setError('End date must be a real date, YYYY-MM-DD.');
      return;
    }
    if (billingStart === null) { setError('Trial length must be a whole number of days, 1–365.'); return; }
    if (hasPromo) {
      if (!promoCostValid) { setError('Enter a valid promotional price (0 or more).'); return; }
      const regularCost = Number(form.cost) || 0;
      if (regularCost > 0 && promoCostNum >= regularCost) {
        setError('Promotional price must be lower than the regular cost per cycle.');
        return;
      }
      if (computedPromoEnd === null) {
        setError(isYearly ? 'Promotion length must be 1–10 years.' : 'Promotion length must be 1–60 months.');
        return;
      }
    }
    setSaving(true);
    setError(null);
    try {
      await onSave({
        ...form,
        name: form.name.trim(),
        cost: Number(form.cost) || 0,
        start_date: billingStart,
        trial_start_date: hasTrial ? form.start_date : null,
        promo_cost: hasPromo ? promoCostNum : null,
        promo_end_date: hasPromo ? computedPromoEnd : null,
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
            <Field label={isLifetime ? 'ONE-TIME PRICE' : hasPromo ? 'REGULAR COST / CYCLE' : 'COST PER CYCLE'}>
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

          {!isLifetime && (
            <Field label="INTRODUCTORY OFFER">
              <View style={s.offerWrap}>
                <View style={s.segment}>
                  {OFFER_MODES.map(m => (
                    <Pressable key={m.value} onPress={() => setOfferMode(m.value)} style={[s.segmentBtn, offerMode === m.value && s.segmentBtnActive]}>
                      <Text style={[s.segmentText, offerMode === m.value && s.segmentTextActive]}>{m.label}</Text>
                    </Pressable>
                  ))}
                </View>

                {hasTrial && (
                  <View style={s.subOffer}>
                    <View style={s.segment}>
                      {TRIAL_OPTIONS.map(o => (
                        <Pressable key={o.value} onPress={() => setTrialPreset(o.value)} style={[s.segmentBtn, trialPreset === o.value && s.segmentBtnActive]}>
                          <Text style={[s.segmentText, trialPreset === o.value && s.segmentTextActive]}>{o.label}</Text>
                        </Pressable>
                      ))}
                    </View>
                    {trialPreset === 'custom' && (
                      <View style={s.daysRow}>
                        <TextInput
                          style={[s.input, s.daysInput]} keyboardType="number-pad"
                          value={customDays} onChangeText={setCustomDays}
                          placeholder="14" placeholderTextColor={C.inkFaint}
                          accessibilityLabel="Trial length in days"
                        />
                        <Text style={s.switchLabel}>days</Text>
                      </View>
                    )}
                    <Text style={s.hint}>
                      {billingStart
                        ? `Start date is when the trial began. First charge: ${fmtDate(billingStart)}`
                        : 'Enter a valid start date and a trial length of 1–365 days'}
                    </Text>
                  </View>
                )}

                {hasPromo && (
                  <View style={s.promoBox}>
                    <View style={s.promoPriceRow}>
                      <Text style={s.promoPriceLabel}>Promo price</Text>
                      <TextInput
                        style={[s.input, s.promoPriceInput]} keyboardType="decimal-pad"
                        value={promoCost} onChangeText={setPromoCost}
                        placeholder="5.00" placeholderTextColor={C.inkFaint}
                        accessibilityLabel="Promotional price per cycle"
                      />
                    </View>
                    <View style={s.segment}>
                      {(isYearly ? YEARLY_PROMO_OPTIONS : MONTHLY_PROMO_OPTIONS).map(o => (
                        <Pressable key={o.value} onPress={() => setPromoPreset(o.value)} style={[s.segmentBtn, effectivePromoPreset === o.value && s.segmentBtnActive]}>
                          <Text style={[s.segmentText, effectivePromoPreset === o.value && s.segmentTextActive]}>{o.label}</Text>
                        </Pressable>
                      ))}
                    </View>
                    {effectivePromoPreset === 'custom' && (
                      <View style={s.daysRow}>
                        <TextInput
                          style={[s.input, s.daysInput]} keyboardType="number-pad"
                          value={customPromo} onChangeText={setCustomPromo}
                          placeholder={isYearly ? '2' : '4'} placeholderTextColor={C.inkFaint}
                          accessibilityLabel={`Promotion length in ${isYearly ? 'years' : 'months'}`}
                        />
                        <Text style={s.switchLabel}>{isYearly ? 'years' : 'months'}</Text>
                      </View>
                    )}
                    <Text style={s.hint}>
                      {computedPromoEnd && promoCostValid
                        ? `Promo: ${fmtMoney(promoCostNum, form.currency)} / ${isYearly ? 'yr' : 'mo'} until ${fmtDate(computedPromoEnd)} · Regular ${fmtMoney(Number(form.cost) || 0, form.currency)} starts ${fmtDate(computedPromoEnd)}`
                        : `Enter promo price and duration (${isYearly ? '1–10 years' : '1–60 months'})`}
                    </Text>
                  </View>
                )}
              </View>
            </Field>
          )}

          {shiftsHistory && (
            <Text style={s.warning}>
              This moves when billing starts. Its {historyCount} recorded payment{historyCount === 1 ? '' : 's'} may no
              longer line up with a billing cycle.
            </Text>
          )}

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
  offerWrap: { gap: 8 },
  subOffer: { gap: 8 },
  promoBox: { borderLeftWidth: 2, borderColor: C.gold, paddingLeft: 10, gap: 8 },
  promoPriceRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  promoPriceLabel: { fontFamily: F.mono, fontSize: 12, color: C.inkSoft },
  promoPriceInput: { width: 120 },
  daysRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  daysInput: { width: 90 },
  hint: { fontFamily: F.mono, fontSize: 10, color: C.inkFaint },
  warning: { fontFamily: F.mono, fontSize: 12, lineHeight: 17, color: C.ink, borderWidth: 2, borderColor: C.gold, backgroundColor: 'rgba(184,134,11,0.1)', padding: 10 },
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
