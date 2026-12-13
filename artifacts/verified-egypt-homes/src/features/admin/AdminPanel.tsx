import { useMemo, useRef, useState } from 'react';
import type { ChangeEvent, ReactElement } from 'react';
import {
  ArrowLeft, ArrowRight, BedDouble, Check, CheckCircle2, ChevronRight, CircleHelp,
  Building2, Clock3, DoorOpen, Eye, ImagePlus, MapPin, Pause, Pencil,
  Play, Plus, Save, Search, ShieldCheck, Snowflake, Trash2, Video, Wifi, X, ExternalLink, Send, ChevronDown,
} from 'lucide-react';
import './admin.css';
import { mediaUrl } from '../../lib/media-url';
import { uploadListingMedia } from '../../lib/storage-upload';

export type AdminListingData = {
  id: string; title: string; area: string; neighborhood: string; monthlyRent: number;
  monthlyFees: number; utilitiesEstimate: number; brokerFee: string; bedrooms: number;
  bathrooms: number; sqm: number; furnished: boolean; shortTerm: boolean;
  internetIncluded: boolean; airConditioning?: boolean; elevator?: boolean; floor?: number;
  videoId?: string; videoCover?: string; sampleOnly: boolean; images: string[]; summary: string;
  rules: string[]; verifiedAt?: string; availableFrom?: string; sourceUrl?: string;
  telegramSourceMessageIds?: number[]; telegramMediaUniqueIds?: string[];
};
export type ManagedListingRecord = { listing: AdminListingData; status: 'draft' | 'published' | 'paused'; updatedAt: string };

type Props = {
  listings: ManagedListingRecord[];
  onSave: (record: ManagedListingRecord) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onLogout: () => void;
};
type DraftForm = Omit<AdminListingData, 'id' | 'verifiedAt' | 'bedrooms' | 'bathrooms' | 'sqm' | 'floor' | 'monthlyRent'> & {
  id: string; verifiedAt?: string; bedrooms: number | null; bathrooms: number | null;
  sqm: number | null; floor: number | null; monthlyRent: number | null;
};
const steps = [
  { name: 'Media', icon: ImagePlus, hint: 'Photos or video' },
  { name: 'Details', icon: DoorOpen, hint: 'The essentials' },
  { name: 'Preview', icon: Eye, hint: 'Review and publish' },
];
const emptyForm = (): DraftForm => ({
  id: '', title: '', area: '', neighborhood: '', monthlyRent: null, monthlyFees: 0, utilitiesEstimate: 0,
  brokerFee: '', bedrooms: null, bathrooms: null, sqm: null, floor: null, furnished: false,
  shortTerm: false, internetIncluded: false, airConditioning: false, elevator: false,
  videoId: undefined, videoCover: undefined, sampleOnly: false, images: [], summary: '', rules: [''], verifiedAt: undefined, availableFrom: '',
});
const fmt = (n: number) => `EGP ${Number(n || 0).toLocaleString('en-US')}`;
const total = (form: DraftForm) => Number(form.monthlyRent || 0) + Number(form.monthlyFees || 0) + Number(form.utilitiesEstimate || 0);
const dateLabel = (date: string) => {
  const parsed = new Date(date);
  return Number.isNaN(parsed.getTime()) ? 'Just now' : parsed.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};
const makeId = () => typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `home-${Date.now()}`;

async function compressImage(file: File): Promise<File> {
  const source = await new Promise<HTMLImageElement>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('This image could not be read.'));
    reader.onload = () => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('This image could not be opened.'));
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
  const scale = Math.min(1, 1500 / Math.max(source.width, source.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(source.width * scale));
  canvas.height = Math.max(1, Math.round(source.height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Image compression is unavailable in this browser.');
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((value) => value ? resolve(value) : reject(new Error('This photo could not be compressed.')), 'image/jpeg', 0.78);
  });
  const baseName = file.name.replace(/\.[^.]+$/, '') || 'listing-photo';
  return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
}

async function dataUrlToFile(dataUrl: string, name: string): Promise<File> {
  const response = await fetch(dataUrl);
  const blob = await response.blob();
  return new File([blob], name, { type: blob.type || 'image/jpeg' });
}

async function createVideoCover(file: File): Promise<string | undefined> {
  const objectUrl = URL.createObjectURL(file);
  try {
    return await new Promise<string>((resolve, reject) => {
      const video = document.createElement('video');
      let settled = false;
      let timeout = 0;
      const finishWithError = (error: Error) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        reject(error);
      };
      timeout = window.setTimeout(() => finishWithError(new Error('Video preview took too long to load.')), 8000);
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.onloadeddata = () => {
        if (settled) return;
        try {
          const canvas = document.createElement('canvas');
          const scale = Math.min(1, 1000 / Math.max(video.videoWidth, video.videoHeight));
          canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
          canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
          const context = canvas.getContext('2d');
          if (!context) { finishWithError(new Error('Video preview is unavailable.')); return; }
          context.drawImage(video, 0, 0, canvas.width, canvas.height);
          settled = true;
          window.clearTimeout(timeout);
          resolve(canvas.toDataURL('image/jpeg', 0.75));
        } catch (error) {
          finishWithError(error instanceof Error ? error : new Error('Video preview is unavailable.'));
        }
      };
      video.onerror = () => finishWithError(new Error('This video could not be opened.'));
      video.src = objectUrl;
      video.load();
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export default function AdminPanel({ listings, onSave, onDelete, onLogout }: Props): ReactElement {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<DraftForm>(emptyForm);
  const [step, setStep] = useState(0);
  const [formError, setFormError] = useState('');
  const [photoError, setPhotoError] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [videoBusy, setVideoBusy] = useState(false);
  const [savedMessage, setSavedMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [overviewError, setOverviewError] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<ManagedListingRecord | null>(null);
  const [filter, setFilter] = useState<'all' | 'draft' | 'published' | 'paused'>('all');
  const [query, setQuery] = useState('');
  const [telegramBusy, setTelegramBusy] = useState(false);
  const [telegramError, setTelegramError] = useState('');
  const [telegramBotUsername, setTelegramBotUsername] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const visibleListings = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return listings.filter((item) => (filter === 'all' || item.status === filter)
      && (!needle || `${item.listing.title} ${item.listing.area} ${item.listing.neighborhood}`.toLowerCase().includes(needle)));
  }, [filter, listings, query]);
  const statusCount = (status: ManagedListingRecord['status']) => listings.filter((item) => item.status === status).length;
  const isExisting = Boolean(form.id && listings.some((item) => item.listing.id === form.id));
  const progress = ((step + 1) / steps.length) * 100;

  const videoPreviewUrl = mediaUrl(form.videoId);

  const setField = <K extends keyof DraftForm>(key: K, value: DraftForm[K]) => setForm((current) => ({ ...current, [key]: value }));
  const startNew = () => { setForm(emptyForm()); setStep(0); setFormError(''); setPhotoError(''); setSavedMessage(''); setEditing(true); };
  const startEdit = (record: ManagedListingRecord) => {
    setForm({ ...emptyForm(), ...record.listing, rules: record.listing.rules.length ? record.listing.rules : [''] });
    setStep(0); setFormError(''); setPhotoError(''); setSavedMessage(''); setEditing(true);
  };
  const closeEditor = () => { setEditing(false); setForm(emptyForm()); setFormError(''); setPhotoError(''); setSavedMessage(''); };
  const validateMedia = () => form.images.length || form.videoId ? '' : 'Add at least one photo or a video to continue.';
  const validateDetails = () => {
    if (!form.area.trim()) return 'Enter the property area.';
    if (!form.monthlyRent || form.monthlyRent <= 0) return 'Enter the monthly rent in EGP.';
    if (form.bedrooms === null || form.bedrooms < 0) return 'Enter the number of bedrooms.';
    return '';
  };
  const persist = async (status: ManagedListingRecord['status']) => {
    if (saving) return;
    if (status === 'published') {
      const mediaIssue = validateMedia();
      if (mediaIssue) { setFormError(mediaIssue); setStep(0); return; }
      const detailIssue = validateDetails();
      if (detailIssue) { setFormError(detailIssue); setStep(1); return; }
    }
    const area = form.area.trim();
    const bedroomLabel = form.bedrooms === 0 ? 'Studio' : `${form.bedrooms}-bedroom`;
    const title = form.title.trim() || (area && form.bedrooms !== null ? `${bedroomLabel} rental in ${area}` : area || 'Untitled property');
    const listing: AdminListingData = {
      ...form, id: form.id || makeId(), title, area,
      summary: form.summary.trim() || `Rental property in ${area}. Confirm current availability and details with the broker.`,
      brokerFee: form.brokerFee.trim(),
      rules: form.rules.map((rule) => rule.trim()).filter(Boolean),
      monthlyRent: Number(form.monthlyRent), monthlyFees: Number(form.monthlyFees),
      utilitiesEstimate: Number(form.utilitiesEstimate), bedrooms: Number(form.bedrooms ?? 0),
      bathrooms: Number(form.bathrooms ?? 0), sqm: Number(form.sqm ?? 0),
      floor: form.floor === null ? undefined : Number(form.floor), sampleOnly: false,
      neighborhood: form.neighborhood || (['Zamalek', 'Maadi', 'New Cairo', 'Dokki'].find((name) => area.toLowerCase().includes(name.toLowerCase())) ?? 'Other'),
      availableFrom: form.availableFrom || undefined,
      verifiedAt: undefined,
    };
    setSaving(true);
    try {
      await onSave({ listing, status, updatedAt: new Date().toISOString() });
      setForm((current) => ({ ...current, id: listing.id, verifiedAt: listing.verifiedAt }));
      setSavedMessage(status === 'published' ? 'Listing published on the website.' : 'Draft saved to your shared workspace.');
      if (status === 'published') { setEditing(false); setForm(emptyForm()); setStep(0); }
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'The listing could not be saved. Try again.');
    } finally {
      setSaving(false);
    }
  };
  const updateStatus = async (record: ManagedListingRecord, status: ManagedListingRecord['status']) => {
    setOverviewError('');
    try {
      await onSave({ ...record, status, updatedAt: new Date().toISOString() });
    } catch (error) {
      setOverviewError(error instanceof Error ? error.message : 'The listing status could not be updated. Try again.');
    }
  };
  const uploadPhotos = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;
    if (form.images.length + files.length > 12) { setPhotoError('Choose up to 12 photos in total.'); return; }
    const invalid = files.find((file) => !file.type.startsWith('image/'));
    if (invalid) { setPhotoError('Please choose image files only.'); return; }
    setPhotoBusy(true); setPhotoError('');
    try {
      for (const file of files) {
        const compressed = await compressImage(file);
        const objectPath = await uploadListingMedia(compressed);
        setForm((current) => ({ ...current, images: [...current.images, objectPath] }));
      }
    } catch (error) {
      setPhotoError(error instanceof Error ? error.message : 'A photo could not be added. Please try again.');
    } finally { setPhotoBusy(false); }
  };
  const uploadVideo = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const supportedVideo = ['video/mp4', 'video/webm', 'video/quicktime'].includes(file.type)
      || /\.(mp4|webm|mov)$/i.test(file.name);
    if (!supportedVideo) { setPhotoError('Choose an MP4, WebM or MOV video.'); return; }
    if (file.size > 50 * 1024 * 1024) { setPhotoError('Keep the video under 50 MB for a quick upload.'); return; }
    setVideoBusy(true); setPhotoError('');
    try {
      const videoId = await uploadListingMedia(file);
      let cover: string | undefined;
      try {
        const coverData = await createVideoCover(file);
        if (coverData) cover = await uploadListingMedia(await dataUrlToFile(coverData, 'listing-video-cover.jpg'));
      } catch {
        // The video can still be used without a poster image.
      }
      setForm((current) => ({ ...current, videoId, videoCover: cover }));
    } catch (error) {
      setPhotoError(error instanceof Error ? error.message : 'The video could not be saved. Try another file.');
    } finally { setVideoBusy(false); }
  };
  const removeVideo = () => {
    setField('videoId', undefined);
    setField('videoCover', undefined);
  };
  const stepForward = () => {
    const issue = step === 0 ? validateMedia() : step === 1 ? validateDetails() : '';
    if (issue) { setFormError(issue); return; }
    setFormError('');
    setStep((current) => Math.min(2, current + 1));
  };
  const reorderImage = (index: number, direction: -1 | 1) => {
    const next = [...form.images]; const target = index + direction;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setField('images', next);
  };
  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleteError('');
    try {
      await onDelete(deleteTarget.listing.id);
      setDeleteTarget(null);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'The listing could not be deleted. Try again.');
    }
  };
  const setupTelegram = async () => {
    if (telegramBusy) return;
    setTelegramBusy(true);
    setTelegramError('');
    try {
      const response = await fetch('/api/admin/telegram/setup', {
        method: 'POST',
        credentials: 'include',
      });
      const result = await response.json().catch(() => ({})) as { username?: string; error?: string };
      if (!response.ok) throw new Error(result.error || 'Telegram could not be connected.');
      setTelegramBotUsername(result.username || 'your bot');
    } catch (error) {
      setTelegramError(error instanceof Error ? error.message : 'Telegram could not be connected.');
    } finally {
      setTelegramBusy(false);
    }
  };

  return (
    <main className="admin-workspace">
      <div className="admin-topline"><div className="admin-topline-inner"><div className="admin-brand"><span className="admin-brand-name">Beyt<i /></span><span className="admin-area-label">Admin</span></div><nav className="admin-top-actions"><a className="admin-view-site" href={import.meta.env.BASE_URL || '/'} target="_blank" rel="noreferrer"><ExternalLink size={14} /><span>View site</span></a><button className="admin-secondary-button admin-logout-button" type="button" onClick={onLogout}>Sign out</button></nav></div></div>
      <div className="admin-content">
        {editing ? (
          <section className="admin-editor" aria-label="Listing editor">
            <div className="admin-editor-heading">
              <button className="admin-back-link" onClick={closeEditor}><ArrowLeft size={15} /> All listings</button>
              <div className="admin-editor-heading-row">
                <div><div className="admin-kicker">{isExisting ? 'Continue your listing' : 'A new rental property'}</div><h1>{form.title || (isExisting ? 'Edit listing' : 'List a rental in 3 quick steps')}</h1><p>Share the essentials, preview your listing and publish in about a minute.</p></div>
                <button className="admin-quiet-save" onClick={() => { void persist('draft'); }} disabled={saving}><Save size={15} />{saving ? 'Saving…' : ' Save draft'}</button>
              </div>
              {form.sourceUrl && <a className="admin-source-link" href={form.sourceUrl} target="_blank" rel="noreferrer">View original Telegram post <ArrowRight size={13} /></a>}
            </div>
            <div className="admin-editor-layout">
              <aside className="admin-step-rail" aria-label="Listing steps">
                <div className="admin-progress-meta"><span>Progress</span><strong>{step + 1}<i> / 3</i></strong></div>
                <div className="admin-progress-track"><span style={{ width: `${progress}%` }} /></div>
                <nav>{steps.map((item, index) => {
                  const StepIcon = item.icon;
                  return <button key={item.name} className={`admin-step-link${step === index ? ' active' : ''}${step > index ? ' done' : ''}`} onClick={() => {
                    if (index <= step) { setStep(index); setFormError(''); return; }
                    if (index === step + 1) {
                      const issue = step === 0 ? validateMedia() : step === 1 ? validateDetails() : '';
                      if (issue) { setFormError(issue); return; }
                      setStep(index); setFormError('');
                    }
                  }} aria-current={step === index ? 'step' : undefined}>
                    <span className="admin-step-icon">{step > index ? <Check size={15} /> : <StepIcon size={15} />}</span><span className="admin-step-copy"><strong>{item.name}</strong><small>{item.hint}</small></span><ChevronRight className="admin-step-chevron" size={14} />
                  </button>;
                })}</nav>
                <div className="admin-rail-note"><Clock3 size={16} /><p><strong>About 60 seconds.</strong><br />Only a few essentials are required.</p></div>
              </aside>
              <div className="admin-form-column">
                <div className="admin-form-card">
                  <div className="admin-step-heading"><div><span className="admin-kicker">Step {step + 1} · {steps[step].name}</span><h2>{['Start with the photos or video.', 'Add the key details.', 'Your listing is ready to publish.'][step]}</h2><p>{['Choose a video or up to 12 photos. You can add both.', 'Area, monthly price and bedrooms are the only required details.', 'Check the preview, then publish. Everything else can be left blank.'][step]}</p></div><span className="admin-step-count">{step + 1} of 3</span></div>
                  {formError && <div className="admin-inline-error" role="alert"><CircleHelp size={16} />{formError}</div>}

                  {step === 0 && <div className="admin-photo-section">
                    <input ref={fileInput} className="admin-file-input" type="file" accept="image/*" multiple onChange={uploadPhotos} aria-label="Choose listing photos" />
                    <input ref={videoInput} className="admin-file-input" type="file" accept="video/mp4,video/webm,video/quicktime" onChange={uploadVideo} aria-label="Choose a listing video" />
                    <div className="admin-media-actions">
                      <button className="admin-media-choice" onClick={() => fileInput.current?.click()} disabled={photoBusy || videoBusy}><ImagePlus size={18} /><span><strong>{photoBusy ? 'Adding photos…' : 'Add photos'}</strong><small>Up to 12 · JPG, PNG or WebP</small></span></button>
                      <button className="admin-media-choice" onClick={() => videoInput.current?.click()} disabled={photoBusy || videoBusy}><Video size={18} /><span><strong>{videoBusy ? 'Saving video…' : form.videoId ? 'Replace video' : 'Add a video'}</strong><small>MP4, WebM or MOV · up to 50 MB</small></span></button>
                    </div>
                    {(form.images.length > 0 || form.videoId) && <div className="admin-media-count">{form.images.length ? `${form.images.length} ${form.images.length === 1 ? 'photo' : 'photos'}` : ''}{form.images.length && form.videoId ? ' · ' : ''}{form.videoId ? 'Video added' : ''}</div>}
                    {form.images.length > 0 && <div className="admin-photo-grid">{form.images.map((image, index) => <article className={`admin-photo-card${index === 0 ? ' cover' : ''}`} key={`${image.slice(0, 42)}-${index}`}><img src={mediaUrl(image)} alt={`Property photo ${index + 1}`} /><div className="admin-photo-cover">{index === 0 ? 'COVER PHOTO' : `PHOTO ${index + 1}`}</div><div className="admin-photo-actions"><button onClick={() => reorderImage(index, -1)} disabled={index === 0} aria-label={`Move photo ${index + 1} earlier`}><ArrowLeft size={14} /></button><button onClick={() => reorderImage(index, 1)} disabled={index === form.images.length - 1} aria-label={`Move photo ${index + 1} later`}><ArrowRight size={14} /></button><button onClick={() => setField('images', form.images.filter((_, i) => i !== index))} aria-label={`Remove photo ${index + 1}`}><Trash2 size={14} /></button></div></article>)}</div>}
                    {form.videoId && <div className="admin-video-preview"><video src={videoPreviewUrl} poster={mediaUrl(form.videoCover)} controls preload="metadata" aria-label="Listing video preview" /><button className="admin-text-action" onClick={removeVideo}><Trash2 size={14} />Remove video</button></div>}
                    {photoError && <div className="admin-inline-error" role="alert">{photoError}</div>}
                    <div className="admin-photo-tip"><ShieldCheck size={17} /><span><strong>Use current property media.</strong> Avoid filters and make sure you have permission to share it. Your first photo becomes the cover.</span></div>
                  </div>}

                  {step === 1 && <div className="admin-fields admin-details-fields">
                    <div className="admin-cost-intro"><MapPin size={16} /><span>Rent is entered in Egyptian pounds (EGP) per month.</span></div>
                    <label className="admin-field"><span>Area <b>Required</b></span><input value={form.area} onChange={(e) => setField('area', e.target.value)} placeholder="e.g. Maadi Degla" autoComplete="address-level2" /><small>Enter the neighbourhood or compound, not the exact address.</small></label>
                    <label className="admin-field"><span>Monthly rent <b>Required</b></span><div className="admin-money-input"><span>EGP</span><input type="number" min="1" value={form.monthlyRent ?? ''} onChange={(e) => setField('monthlyRent', e.target.value === '' ? null : Number(e.target.value))} placeholder="28,000" /></div></label>
                    <label className="admin-field"><span><BedDouble size={14} />Bedrooms <b>Required</b></span><select value={form.bedrooms === null ? '' : form.bedrooms} onChange={(e) => setField('bedrooms', e.target.value === '' ? null : Number(e.target.value))}><option value="">Choose bedrooms</option><option value="0">Studio</option>{Array.from({ length: 10 }, (_, index) => index + 1).map((count) => <option key={count} value={count}>{count} {count === 1 ? 'bedroom' : 'bedrooms'}</option>)}</select></label>
                    <div className="admin-field"><span>Bathrooms <i>optional</i></span><input type="number" min="1" max="20" value={form.bathrooms ?? ''} onChange={(e) => setField('bathrooms', e.target.value === '' ? null : Number(e.target.value))} placeholder="e.g. 2" /></div>
                    <section className="admin-optional-panel">
                      <div className="admin-optional-heading"><strong>More details</strong><span>Optional</span></div>
                      <div className="admin-optional-grid">
                        <label><span>Size <i>m²</i></span><input type="number" min="1" value={form.sqm ?? ''} onChange={(e) => setField('sqm', e.target.value === '' ? null : Number(e.target.value))} placeholder="e.g. 118" /></label>
                        <label><span>Floor</span><input type="number" value={form.floor ?? ''} onChange={(e) => setField('floor', e.target.value === '' ? null : Number(e.target.value))} placeholder="e.g. 3" /></label>
                        <label className="admin-availability-field"><span>Available from</span><input type="date" value={form.availableFrom || ''} onChange={(e) => setField('availableFrom', e.target.value)} /></label>
                      </div>
                      <div className="admin-feature-heading">Features <span>Optional</span></div>
                      <div className="admin-feature-chips">
                        <label><input type="checkbox" checked={form.furnished} onChange={(e) => setField('furnished', e.target.checked)} /><span><Check size={13} />Furnished</span></label>
                        <label><input type="checkbox" checked={form.internetIncluded} onChange={(e) => setField('internetIncluded', e.target.checked)} /><span><Wifi size={13} />WiFi</span></label>
                        <label><input type="checkbox" checked={Boolean(form.airConditioning)} onChange={(e) => setField('airConditioning', e.target.checked)} /><span><Snowflake size={13} />AC</span></label>
                        <label><input type="checkbox" checked={Boolean(form.elevator)} onChange={(e) => setField('elevator', e.target.checked)} /><span><Building2 size={13} />Elevator</span></label>
                      </div>
                    </section>
                  </div>}

                  {step === 2 && <div className="admin-review">
                    <div className="admin-preview-note"><Eye size={16} /><span>Review the rental details before you publish. Optional details can stay blank.</span></div>
                    <article className="admin-renter-preview">
                      <div className="admin-preview-gallery">
                        {videoPreviewUrl ? <video src={videoPreviewUrl} poster={mediaUrl(form.videoCover)} controls preload="metadata" aria-label="Listing video preview" /> : form.images[0] ? <img src={mediaUrl(form.images[0])} alt="Cover photo preview" /> : <div className="admin-no-photo"><ImagePlus size={21} /><span>Photos not added yet</span></div>}
                        <div>{form.images.slice(videoPreviewUrl ? 0 : 1, 3).map((img, i) => <img key={i} src={mediaUrl(img)} alt={`Additional listing photo ${i + 2}`} />)}</div>
                      </div>
                      <div className="admin-preview-body">
                        <div className="admin-preview-location">{form.area || 'Area'} · Egypt{form.sqm ? ` · ${form.sqm} m²` : ''}</div>
                        <h3>{form.title || (form.area ? `${form.bedrooms === 0 ? 'Studio' : `${form.bedrooms ?? '—'}-bedroom`} rental in ${form.area}` : 'Your rental listing')}</h3>
                        <div className="admin-preview-facts">{form.bedrooms === 0 ? 'Studio' : `${form.bedrooms ?? '—'} bed`}{form.bathrooms ? <> <span>·</span> {form.bathrooms} bath</> : null}{form.floor !== null ? <> <span>·</span> Floor {form.floor}</> : null}</div>
                        <div className="admin-preview-features">{[form.furnished && 'Furnished', form.internetIncluded && 'WiFi', form.airConditioning && 'AC', form.elevator && 'Elevator'].filter((feature): feature is string => typeof feature === 'string').map((feature) => <span key={feature}>{feature}</span>)}</div>
                        <p>{form.summary || `Rental property in ${form.area || 'your chosen area'}. Contact the broker to confirm availability and details.`}</p>
                        <div className="admin-preview-price"><strong>{fmt(Number(form.monthlyRent || 0))}</strong><span>/ month</span></div>
                        {form.availableFrom && <div className="admin-preview-availability">Available from {dateLabel(form.availableFrom)}</div>}
                      </div>
                    </article>
                    <div className="admin-safety-note"><ShieldCheck size={16} /><span>Confirm the price, property details and media with the owner. This preview stays private until you publish.</span></div>
                  </div>}

                  <div className="admin-form-footer">
                    <div>{step > 0 && <button className="admin-secondary-button" onClick={() => { setFormError(''); setStep((current) => current - 1); }}><ArrowLeft size={15} />Back</button>}</div>
                    {step < 2 ? <button className="admin-primary-button" onClick={stepForward} disabled={photoBusy || videoBusy || saving}>Continue <ArrowRight size={15} /></button> : <div className="admin-review-actions"><button className="admin-secondary-button" onClick={() => { void persist('draft'); }} disabled={saving}><Save size={15} />Save draft</button><button className="admin-primary-button" onClick={() => { void persist('published'); }} disabled={saving}><CheckCircle2 size={16} />{saving ? 'Saving…' : 'Publish listing'}</button></div>}
                  </div>
                  {savedMessage && <div className="admin-success-message" role="status"><CheckCircle2 size={16} />{savedMessage}</div>}
                </div>
              </div>
            </div>
          </section>
        ) : (
          <section className="admin-overview">
            <div className="admin-overview-head">
              <div><div className="admin-kicker">Listings workspace</div><h1>Your properties</h1><p>Add, review and publish the homes renters see on Beyt.</p></div>
              <button className="admin-primary-button admin-create-button" aria-label="Add a property listing" onClick={startNew}><Plus size={17} /><span>Add a property</span></button>
            </div>
            <section className="admin-telegram-import" aria-label="Import Telegram listings">
              <span className="admin-telegram-icon"><Send size={18} /></span>
              <div className="admin-telegram-copy">
                <h2>{telegramBotUsername ? `Telegram connected as @${telegramBotUsername}` : 'Import listings from Telegram'}</h2>
                <p>{telegramBotUsername ? 'Send one captioned photo, video or album per listing to the bot. Each one arrives here as a draft.' : 'Connect your bot and every listing post becomes a draft you can review and publish.'}</p>
                <details className="admin-telegram-help">
                  <summary>Setup steps<ChevronDown size={14} /></summary>
                  <p>{telegramBotUsername
                    ? `Send /start to the bot to get your Telegram ID. Save it as TELEGRAM_ADMIN_USER_ID in Replit Secrets, then send one captioned photo, video or photo album for each listing. To import channel posts automatically, add the bot as an admin of @MHCoApartmentsEgypt.`
                    : 'Create a bot with @BotFather and save its token as TELEGRAM_BOT_TOKEN in Replit Secrets. Connect it here, send /start to get your Telegram ID, then save that as TELEGRAM_ADMIN_USER_ID. You can send new listing messages directly or forward older posts from @MHCoApartmentsEgypt.'}</p>
                  <small>Send one captioned photo, video or photo album per listing; separate messages become separate drafts. Listing details still import if a video exceeds Telegram’s 20 MB limit, and its preview image is saved when available. To add the full clip, open the Telegram source and upload it here (up to 50 MB). Drafts stay unpublished until you review and publish them.</small>
                </details>
              </div>
              <div className="admin-telegram-actions">
                <button className="admin-secondary-button" onClick={() => { void setupTelegram(); }} disabled={telegramBusy}>
                  {telegramBusy ? 'Connecting…' : telegramBotUsername ? 'Reconnect bot' : 'Connect bot'}
                  <ArrowRight size={14} />
                </button>
                {telegramError && <div className="admin-inline-error" role="alert">{telegramError}</div>}
              </div>
            </section>
            {overviewError && <div className="admin-inline-error" role="alert">{overviewError}</div>}
            <div className="admin-overview-stats" role="tablist" aria-label="Filter listings by status">
              {([['all', 'All properties', listings.length], ['published', 'Live on site', statusCount('published')], ['draft', 'Drafts', statusCount('draft')], ['paused', 'Paused', statusCount('paused')]] as const).map(([value, label, count]) => (
                <button key={value} type="button" role="tab" aria-selected={filter === value} className={filter === value ? 'active' : ''} onClick={() => setFilter(value)}>
                  <span>{label}</span><strong>{count}</strong>
                </button>
              ))}
            </div>
            <div className="admin-listing-toolbar"><div><h2>{filter === 'all' ? 'All properties' : filter === 'published' ? 'Live on site' : filter === 'draft' ? 'Drafts' : 'Paused'}</h2><span>{visibleListings.length} {visibleListings.length === 1 ? 'property' : 'properties'}</span></div><label className="admin-search"><Search size={15} /><span className="sr-only">Search properties</span><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by title or area" /></label></div>
            {visibleListings.length ? <div className="admin-listing-table">
               <div className="admin-table-head"><span>PROPERTY</span><span>MONTHLY TOTAL</span><span>STATUS</span><span>UPDATED</span><span className="admin-actions-heading">ACTIONS</span></div>
              {visibleListings.map((record) => {
                const home = record.listing;
                return <article className="admin-listing-row" key={home.id} data-testid={`card-listing-${home.id}`}>
                  <div className="admin-listing-home">{home.images[0] || home.videoCover ? <img src={mediaUrl(home.images[0] || home.videoCover)} alt="" /> : <div className="admin-thumb-placeholder"><ImagePlus size={17} /></div>}<div><strong>{home.title || 'Untitled property'}</strong><span>{home.area || home.neighborhood || 'Egypt'}{home.sqm ? ` · ${home.sqm} m²` : ''}</span>{home.sourceUrl && <a href={home.sourceUrl} target="_blank" rel="noreferrer">Telegram source</a>}</div></div>
                  <div className="admin-listing-total" data-label="Monthly total"><strong>{fmt(home.monthlyRent + home.monthlyFees + home.utilitiesEstimate)}</strong><span>per month est.</span></div>
                  <div><span className={`admin-status-pill ${record.status}`}>{record.status === 'published' ? <CheckCircle2 size={13} /> : record.status === 'paused' ? <Pause size={12} /> : <Clock3 size={13} />}{record.status === 'published' ? 'Published' : record.status === 'paused' ? 'Paused' : 'Draft'}</span></div>
                  <div className="admin-updated" data-label="Updated">{dateLabel(record.updatedAt)}</div>
                  <div className="admin-row-actions">
                    <button aria-label={`Edit ${home.title || 'listing'}`} onClick={() => startEdit(record)}><Pencil size={15} /><span>Edit</span></button>
                    {record.status === 'published' ? <button aria-label={`Pause ${home.title || 'listing'}`} onClick={() => { void updateStatus(record, 'paused'); }}><Pause size={15} /><span>Pause</span></button> : record.status === 'paused' ? <button aria-label={`Resume ${home.title || 'listing'}`} onClick={() => { void updateStatus(record, 'published'); }}><Play size={15} /><span>Resume</span></button> : null}
                    <button className="admin-delete-action" aria-label={`Delete ${home.title || 'listing'}`} onClick={() => setDeleteTarget(record)}><Trash2 size={15} /><span>Delete</span></button>
                  </div>
                </article>;
              })}
            </div> : <div className="admin-empty-state">
              <div className="admin-empty-art"><span /><span /><span /><MapPin size={20} /></div>
              <div className="admin-kicker">{filter === 'all' ? 'A good place to begin' : 'Nothing here yet'}</div>
              <h2>{query ? 'No properties match your search.' : filter === 'all' ? 'Start with your first property.' : 'No properties in this view yet.'}</h2>
              <p>{filter === 'all' ? 'Add the key rental details, save a draft and return whenever you are ready.' : 'Try another status filter, or add a Cairo rental property.'}</p>
              {filter === 'all' && !query ? <button className="admin-primary-button" onClick={startNew}><Plus size={16} />Add a property</button> : <button className="admin-secondary-button" onClick={() => { setFilter('all'); setQuery(''); }}>Show all properties</button>}
            </div>}
            <div className="admin-footnote"><ShieldCheck size={15} /><span>Confirm every cost and property detail before sharing a listing.</span></div>
          </section>
        )}
      </div>
      {deleteTarget && <div className="admin-dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setDeleteTarget(null); }}><section className="admin-confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="admin-delete-title" aria-describedby="admin-delete-description"><span className="admin-delete-icon"><Trash2 size={19} /></span><button className="admin-dialog-close" aria-label="Cancel deletion" onClick={() => setDeleteTarget(null)}><X size={17} /></button><div className="admin-kicker">Permanent action</div><h2 id="admin-delete-title">Remove this listing?</h2><p id="admin-delete-description"><strong>{deleteTarget.listing.title || 'Untitled home'}</strong> will be permanently removed from the shared workspace and website. This cannot be undone.</p>{deleteError && <div className="admin-inline-error" role="alert">{deleteError}</div>}<div className="admin-dialog-actions"><button className="admin-secondary-button" onClick={() => setDeleteTarget(null)}>Keep listing</button><button className="admin-danger-button" onClick={() => { void confirmDelete(); }}>Delete permanently <Trash2 size={14} /></button></div></section></div>}
    </main>
  );
}