import { Checkbox, Field, Input } from './ui';

export const EMPTY_ADDRESS = {
  label: 'Home',
  fullName: '',
  phone: '',
  line1: '',
  line2: '',
  city: '',
  state: '',
  postalCode: '',
  country: 'India',
  isDefault: false,
};

const PHONE_RE = /^[+]?[0-9][0-9\s\-()]{6,19}$/;
const PIN_RE = /^[A-Za-z0-9 -]{3,12}$/;

/** Client-side mirror of the server's address rules for instant feedback. */
export function validateAddress(address) {
  const errors = {};
  if (!address.fullName || address.fullName.trim().length < 1) errors.fullName = 'Full name is required';
  else if (address.fullName.trim().length > 100) errors.fullName = 'Full name is too long';
  if (!address.phone || !PHONE_RE.test(address.phone.trim())) errors.phone = 'Enter a valid phone number';
  if (!address.line1 || address.line1.trim().length < 1) errors.line1 = 'Address line 1 is required';
  if (!address.city || address.city.trim().length < 1) errors.city = 'City is required';
  if (!address.state || address.state.trim().length < 1) errors.state = 'State is required';
  if (!address.postalCode || !PIN_RE.test(address.postalCode.trim())) errors.postalCode = 'Enter a valid postal code';
  if (address.label && address.label.trim().length > 30) errors.label = 'Label must be 30 characters or fewer';
  return errors;
}

/** Converts a UI address object to the exact payload the API expects. */
export function addressPayload(address) {
  return {
    label: (address.label || 'Home').trim() || 'Home',
    fullName: address.fullName.trim(),
    phone: address.phone.trim(),
    line1: address.line1.trim(),
    line2: (address.line2 || '').trim(),
    city: address.city.trim(),
    state: address.state.trim(),
    postalCode: address.postalCode.trim(),
    country: (address.country || 'India').trim() || 'India',
    isDefault: Boolean(address.isDefault),
  };
}

/** Controlled address fieldset shared by checkout and the account address book. */
export default function AddressFields({ value, onChange, errors = {}, idPrefix = 'addr', showLabel = true }) {
  const set = (key) => (event) => onChange({ ...value, [key]: event.target.value });
  const err = (key) => (errors[key] ? <p className="mt-1 text-xs font-medium text-red-600">{errors[key]}</p> : null);

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {showLabel && (
        <Field label="Label" htmlFor={`${idPrefix}-label`} hint="e.g. Home, Studio, Parents’ place">
          <Input id={`${idPrefix}-label`} value={value.label} onChange={set('label')} placeholder="Home" maxLength={30} />
          {err('label')}
        </Field>
      )}
      <Field label="Full name" htmlFor={`${idPrefix}-fullName`} required className={showLabel ? '' : 'sm:col-span-2'}>
        <Input id={`${idPrefix}-fullName`} value={value.fullName} onChange={set('fullName')} autoComplete="name" placeholder="Recipient’s full name" aria-invalid={Boolean(errors.fullName)} />
        {err('fullName')}
      </Field>
      <Field label="Phone number" htmlFor={`${idPrefix}-phone`} required>
        <Input id={`${idPrefix}-phone`} value={value.phone} onChange={set('phone')} autoComplete="tel" placeholder="+91 98765 43210" aria-invalid={Boolean(errors.phone)} />
        {err('phone')}
      </Field>
      <Field label="Address line 1" htmlFor={`${idPrefix}-line1`} required className="sm:col-span-2">
        <Input id={`${idPrefix}-line1`} value={value.line1} onChange={set('line1')} autoComplete="address-line1" placeholder="House / flat no., building, street, area" aria-invalid={Boolean(errors.line1)} />
        {err('line1')}
      </Field>
      <Field label="Address line 2 (optional)" htmlFor={`${idPrefix}-line2`} className="sm:col-span-2">
        <Input id={`${idPrefix}-line2`} value={value.line2} onChange={set('line2')} autoComplete="address-line2" placeholder="Landmark, floor, unit" />
      </Field>
      <Field label="City" htmlFor={`${idPrefix}-city`} required>
        <Input id={`${idPrefix}-city`} value={value.city} onChange={set('city')} autoComplete="address-level2" aria-invalid={Boolean(errors.city)} />
        {err('city')}
      </Field>
      <Field label="State" htmlFor={`${idPrefix}-state`} required>
        <Input id={`${idPrefix}-state`} value={value.state} onChange={set('state')} autoComplete="address-level1" aria-invalid={Boolean(errors.state)} />
        {err('state')}
      </Field>
      <Field label="PIN code" htmlFor={`${idPrefix}-postalCode`} required>
        <Input id={`${idPrefix}-postalCode`} value={value.postalCode} onChange={set('postalCode')} autoComplete="postal-code" placeholder="400001" aria-invalid={Boolean(errors.postalCode)} />
        {err('postalCode')}
      </Field>
      <Field label="Country" htmlFor={`${idPrefix}-country`}>
        <Input id={`${idPrefix}-country`} value={value.country} onChange={set('country')} autoComplete="country-name" />
      </Field>
      <div className="sm:col-span-2">
        <Checkbox
          label="Set as my default delivery address"
          checked={Boolean(value.isDefault)}
          onChange={(event) => onChange({ ...value, isDefault: event.target.checked })}
        />
      </div>
    </div>
  );
}
