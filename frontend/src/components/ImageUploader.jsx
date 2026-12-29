import { useRef, useState } from 'react';
import { ImagePlus, Link2, Trash2, UploadCloud } from 'lucide-react';
import { api, unwrap, apiErrorMessage } from '../lib/api';
import { Button, Input, Notice, SafeImage } from './ui';
import { toast } from '../store/toastStore';

/** Uploads image files to /uploads and returns `{ url, publicId, alt }` records. */
export async function uploadImageFiles(files, folder = 'products') {
  const form = new FormData();
  for (const file of files) form.append('images', file);
  form.append('folder', folder);
  const { images } = unwrap(await api.post('/uploads', form));
  return images;
}

/**
 * Multi-image manager used by product forms. Supports local uploads (validated
 * server-side by magic bytes) as well as adding remote image URLs.
 */
export default function ImageUploader({ images, onChange, folder = 'products', max = 6 }) {
  const inputRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [url, setUrl] = useState('');
  const [alt, setAlt] = useState('');
  const [error, setError] = useState('');

  const addImages = (incoming) => {
    const next = [...images, ...incoming].slice(0, max);
    onChange(next);
  };

  const handleFiles = async (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;
    if (images.length + files.length > max) {
      setError(`You can add up to ${max} images.`);
      return;
    }
    setError('');
    setUploading(true);
    try {
      const uploaded = await uploadImageFiles(files, folder);
      addImages(uploaded.map((img) => ({ ...img, alt: alt.trim() || '' })));
      toast.success(`${uploaded.length} image${uploaded.length > 1 ? 's' : ''} uploaded`);
    } catch (err) {
      const message = apiErrorMessage(err, 'Upload failed. Use JPEG, PNG or WebP files up to 5 MB.');
      setError(message);
      toast.error(message, 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const addUrl = () => {
    const value = url.trim();
    if (!value) return;
    if (!/^https?:\/\//i.test(value)) {
      setError('Image URL must start with http:// or https://');
      return;
    }
    if (images.length >= max) {
      setError(`You can add up to ${max} images.`);
      return;
    }
    setError('');
    addImages([{ url: value, publicId: '', alt: alt.trim() }]);
    setUrl('');
    setAlt('');
  };

  return (
    <div>
      {images.length > 0 ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {images.map((img, index) => (
            <div key={`${img.url}-${index}`} className="group relative aspect-square overflow-hidden rounded-2xl border border-line bg-sand">
              <SafeImage src={img.url} alt={img.alt || `Image ${index + 1}`} className="h-full w-full object-cover" />
              {index === 0 && (
                <span className="absolute left-2 top-2 rounded-full bg-cream/95 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-forest-900">Cover</span>
              )}
              <button
                type="button"
                onClick={() => onChange(images.filter((_, i) => i !== index))}
                aria-label={`Remove image ${index + 1}`}
                className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-forest-950/70 text-ivory transition-colors hover:bg-red-600"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
          {images.length < max && (
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={uploading}
              className="flex aspect-square flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-forest-900/25 bg-ivory/60 text-sm font-medium text-forest-800 transition-colors hover:border-forest-700 hover:bg-forest-50"
            >
              {uploading ? <UploadCloud className="h-5 w-5 animate-pulse" /> : <ImagePlus className="h-5 w-5" />}
              {uploading ? 'Uploading…' : 'Add image'}
            </button>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-forest-900/25 bg-ivory/60 px-6 py-10 text-center transition-colors hover:border-forest-700 hover:bg-forest-50"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-forest-900 text-ivory">
            <UploadCloud className="h-5 w-5" />
          </span>
          <span className="text-sm font-semibold text-forest-900">{uploading ? 'Uploading…' : 'Upload product photos'}</span>
          <span className="text-xs text-muted">JPEG, PNG or WebP · up to 5 MB each · max {max} images</span>
        </button>
      )}

      <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" onChange={handleFiles} data-testid="image-file-input" />

      <div className="mt-4 rounded-2xl border border-line bg-ivory/50 p-4">
        <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-forest-900">
          <Link2 className="h-3.5 w-3.5" /> Or add an image by URL
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://images.example.com/photo.jpg" aria-label="Image URL" className="flex-1" />
          <Input value={alt} onChange={(event) => setAlt(event.target.value)} placeholder="Alt text (optional)" aria-label="Image alt text" className="sm:w-44" />
          <Button variant="secondary" size="md" onClick={addUrl} disabled={!url.trim()}>
            Add
          </Button>
        </div>
      </div>

      {error && (
        <Notice tone="error" className="mt-3">
          {error}
        </Notice>
      )}
    </div>
  );
}
