import { useState } from 'react';
import { apiErrorMessage } from '../lib/api';
import { Button, Field, Input, Modal, Notice, Textarea } from './ui';

/**
 * Small modal for a single optional/required note or reason (rejections,
 * suspensions, moderation notes, refund decisions). Mount it conditionally so
 * each opening starts with fresh state.
 */
export default function PromptModal({
  title,
  description,
  label = 'Note',
  hint,
  placeholder = '',
  required = false,
  requiredMessage = 'This field is required',
  minLength = 0,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
  initialValue = '',
  multiline = true,
  onClose,
  onSubmit,
  testId = 'prompt-submit',
}) {
  const [value, setValue] = useState(initialValue);
  const [error, setError] = useState('');
  const [serverError, setServerError] = useState('');
  const [saving, setSaving] = useState(false);
  const trimmed = value.trim();

  const submit = async (event) => {
    event.preventDefault();
    setError('');
    setServerError('');
    if (required && !trimmed) {
      setError(requiredMessage);
      return;
    }
    if (minLength > 0 && trimmed.length < minLength) {
      setError(`Please write at least ${minLength} characters (currently ${trimmed.length}).`);
      return;
    }
    setSaving(true);
    try {
      await onSubmit(trimmed);
      onClose();
    } catch (err) {
      setServerError(apiErrorMessage(err, 'That action could not be completed. Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={() => !saving && onClose()}
      title={title}
      description={description}
      size="md"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>
            {cancelLabel}
          </Button>
          <Button variant={tone} size="sm" type="submit" form="prompt-modal-form" loading={saving} data-testid={testId}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <form id="prompt-modal-form" onSubmit={submit} noValidate className="space-y-4">
        {serverError && <Notice tone="error">{serverError}</Notice>}
        <Field label={label} htmlFor="prompt-modal-input" required={required} error={error} hint={hint}>
          {multiline ? (
            <Textarea id="prompt-modal-input" rows={3} value={value} onChange={(event) => setValue(event.target.value)} placeholder={placeholder} maxLength={1000} autoFocus />
          ) : (
            <Input id="prompt-modal-input" value={value} onChange={(event) => setValue(event.target.value)} placeholder={placeholder} maxLength={1000} autoFocus />
          )}
        </Field>
      </form>
    </Modal>
  );
}
