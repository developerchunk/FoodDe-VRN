import { useEffect, useState } from "react";
import { deleteDishImage, isMobile, listKitchens, saveKitchen, tenDigits, uploadKitchenImage } from "../api";
import { prepareDishPhoto } from "../image";
import PhotoField from "../PhotoField";
import { Badge, Drawer, Field, LoadState, PageHead, Switch } from "../ui";
import { blankToNull, timeIn, timeOut, useLoad, useNotice } from "../helpers";
import "./menu.css";

/**
 * Partner kitchens. The WhatsApp number is where its orders go, with the
 * Accept / Reject buttons, and its hours decide when its dishes can be ordered.
 * Switching a kitchen off takes every one of its dishes off the guest menu.
 *
 * Guests browse by kitchen, so each one also has a public profile: a photo, a
 * one-line tagline, what it cooks, its story and what it does well. Only the
 * profile is shown to guests -- never the WhatsApp number, owner or GST.
 */

/* "North Indian, Sweets" <-> ["North Indian", "Sweets"]; one highlight per line. */
const listIn = (a, sep) => (a ?? []).join(sep);
const listOut = (s, re) =>
  String(s ?? "")
    .split(re)
    .map((x) => x.trim())
    .filter(Boolean);

/* The restaurant's own Google Maps link (Share → Copy link). The database
   holds the same rule (0039): an https Google Maps address only. */
const MAP_LINK =
  /^https:\/\/(maps\.app\.goo\.gl\/|goo\.gl\/maps\/|(www\.)?google\.(com|co\.in)\/maps([/?]|$)|maps\.google\.(com|co\.in)([/?]|$))/i;

/* Never let a failed clean-up of an old photo spoil a save that worked. */
const dropImage = (url) => {
  if (url) deleteDishImage(url).catch(() => {});
};

const EMPTY = {
  place_name: "",
  owner_name: "",
  whatsapp_number: "",
  address: "",
  area: "",
  pin_code: "",
  city: "Vrindavan",
  latitude: "",
  longitude: "",
  opens_at: "",
  closes_at: "",
  is_sunday_off: false,
  fssai_license: "",
  gst_number: "",
  is_active: true,
  tagline: "",
  about: "",
  cuisines: "",
  highlights: "",
  is_original: false,
  since_year: "",
  sort_order: "0",
  map_url: "",
};

const hours = (k) =>
  !k.opens_at || !k.closes_at
    ? "No hours — closed"
    : timeIn(k.opens_at) === timeIn(k.closes_at)
      ? "Open 24 hours"
      : `${timeIn(k.opens_at)} – ${timeIn(k.closes_at)}`;

function validate(f) {
  const e = {};
  if (f.place_name.trim().length < 2) e.place_name = "A name is required.";
  if (!isMobile(f.whatsapp_number)) e.whatsapp_number = "A 10-digit Indian mobile number.";
  /* Without hours a kitchen is closed (migration 0028), so a kitchen saved
     without them would quietly take its dishes off sale. */
  if (!f.opens_at) e.opens_at = "When the kitchen starts taking orders.";
  if (!f.closes_at) e.closes_at = "When it stops. May be after midnight.";
  for (const k of ["latitude", "longitude"]) {
    if (f[k] !== "" && f[k] != null && !Number.isFinite(Number(f[k]))) e[k] = "A number, e.g. 27.5723";
  }
  if (f.since_year !== "" && !/^(18|19|20)\d\d$/.test(String(f.since_year).trim()))
    e.since_year = "A year, e.g. 1998";
  if (!/^-?\d+$/.test(String(f.sort_order).trim())) e.sort_order = "A whole number, e.g. 10";
  if (f.tagline.length > 80) e.tagline = "Keep it under 80 characters.";
  if (!f.map_url.trim()) e.map_url = "Paste the restaurant's link from Google Maps.";
  else if (!MAP_LINK.test(f.map_url.trim()))
    e.map_url = "That is not a Google Maps link. In Google Maps: Share → Copy link.";
  return e;
}

function KitchenForm({ initial, onSaved, onClose }) {
  const [f, setF] = useState(() => ({
    ...EMPTY,
    ...initial,
    opens_at: timeIn(initial?.opens_at),
    closes_at: timeIn(initial?.closes_at),
    latitude: initial?.latitude ?? "",
    longitude: initial?.longitude ?? "",
    tagline: initial?.tagline ?? "",
    about: initial?.about ?? "",
    cuisines: listIn(initial?.cuisines, ", "),
    highlights: listIn(initial?.highlights, "\n"),
    since_year: initial?.since_year ?? "",
    sort_order: String(initial?.sort_order ?? 0),
    map_url: initial?.map_url ?? "",
  }));
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const notify = useNotice();
  /* The photo, as on the dish and category forms: shrunk here, uploaded on
     save, the old one deleted only once the new one is saved. */
  const [savedUrl, setSavedUrl] = useState(initial?.cover_url ?? null);
  /* A new kitchen whose photo fails is still saved; saving again updates that
     row rather than adding a second kitchen. */
  const [rowId, setRowId] = useState(initial?.id);
  const [photo, setPhoto] = useState(null);
  const [removing, setRemoving] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [photoError, setPhotoError] = useState("");
  useEffect(() => () => photo && URL.revokeObjectURL(photo.url), [photo]);

  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setPhotoError("");
    setProcessing(true);
    try {
      const out = await prepareDishPhoto(file);
      setPhoto({ ...out, url: URL.createObjectURL(out.blob) });
      setRemoving(false);
    } catch (err) {
      setPhotoError(err.message);
    } finally {
      setProcessing(false);
    }
  };
  const shownUrl = photo?.url ?? (removing ? null : savedUrl);
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    const errs = validate(f);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    let uploaded = null;
    try {
      let row = await saveKitchen({
        id: rowId,
        place_name: f.place_name.trim(),
        owner_name: blankToNull(f.owner_name),
        whatsapp_number: tenDigits(f.whatsapp_number),
        address: blankToNull(f.address),
        area: blankToNull(f.area),
        pin_code: blankToNull(f.pin_code),
        city: blankToNull(f.city) ?? "Vrindavan",
        latitude: f.latitude === "" ? null : Number(f.latitude),
        longitude: f.longitude === "" ? null : Number(f.longitude),
        opens_at: timeOut(f.opens_at),
        closes_at: timeOut(f.closes_at),
        is_sunday_off: f.is_sunday_off,
        fssai_license: blankToNull(f.fssai_license),
        gst_number: blankToNull(f.gst_number),
        is_active: f.is_active,
        tagline: blankToNull(f.tagline),
        about: blankToNull(f.about),
        cuisines: listOut(f.cuisines, /,/),
        highlights: listOut(f.highlights, /\n/),
        is_original: f.is_original,
        since_year: f.since_year === "" ? null : Number(f.since_year),
        sort_order: Number(f.sort_order),
        map_url: f.map_url.trim(),
        ...(removing && !photo ? { cover_url: null } : {}),
      });
      setRowId(row.id);
      /* The photo's file name carries the kitchen id, so the row comes first. */
      if (photo) {
        uploaded = await uploadKitchenImage(row.id, photo.blob);
        row = await saveKitchen({ id: row.id, cover_url: uploaded });
      }
      if ((photo || removing) && savedUrl && savedUrl !== row.cover_url) dropImage(savedUrl);
      setSavedUrl(row.cover_url ?? null);
      notify(initial?.id ? "Kitchen saved" : "Kitchen added");
      onSaved(row);
    } catch (err) {
      dropImage(uploaded);
      notify(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer
      open
      title={initial?.id ? `Edit ${initial.place_name}` : "Add a kitchen"}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" form="kitchen-form" className="btn btn-primary" disabled={busy}>
            {busy ? "Saving…" : "Save kitchen"}
          </button>
        </>
      }
    >
      <form id="kitchen-form" className="adm-form" onSubmit={submit} noValidate>
        <Field label="Kitchen name" required error={errors.place_name} wide>
          <input className="input" value={f.place_name} onChange={set("place_name")} />
        </Field>
        <Field label="Owner" hint="Who to ask for">
          <input className="input" value={f.owner_name ?? ""} onChange={set("owner_name")} />
        </Field>
        <Field
          label="WhatsApp number"
          required
          error={errors.whatsapp_number}
          hint="Orders arrive here with Accept / Reject buttons"
        >
          <input className="input" inputMode="tel" value={f.whatsapp_number} onChange={set("whatsapp_number")} />
        </Field>

        <h3 className="adm-section-title">What guests see</h3>
        <PhotoField
          label="Kitchen photo"
          shownUrl={shownUrl}
          photo={photo}
          processing={processing}
          error={photoError}
          removing={removing && Boolean(savedUrl)}
          onPick={pick}
          onRemove={() => {
            setPhoto(null);
            setRemoving(true);
          }}
          onUndo={() => setRemoving(false)}
        />
        <Field
          label="Google Maps link"
          required
          error={errors.map_url}
          hint="Open the restaurant in Google Maps → Share → Copy link. Guests open it from About restaurant."
          wide
        >
          <input
            className="input"
            type="url"
            inputMode="url"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="https://maps.app.goo.gl/…"
            value={f.map_url}
            onChange={set("map_url")}
          />
        </Field>
        <Field label="Tagline" error={errors.tagline} hint="One line, e.g. Home-style Brijwasi thalis" wide>
          <input className="input" maxLength={80} value={f.tagline} onChange={set("tagline")} />
        </Field>
        <Field label="Cuisines" hint="Comma-separated, e.g. North Indian, Sweets, Chaat" wide>
          <input className="input" value={f.cuisines} onChange={set("cuisines")} />
        </Field>
        <Field label="About the kitchen" hint="Its story, in a few sentences" wide>
          <textarea className="textarea" rows={4} value={f.about} onChange={set("about")} />
        </Field>
        <Field label="Highlights" hint="One per line, e.g. Cooked in desi ghee" wide>
          <textarea className="textarea" rows={3} value={f.highlights} onChange={set("highlights")} />
        </Field>
        <Field label="Serving since" error={errors.since_year} hint="Year, e.g. 1998">
          <input className="input" inputMode="numeric" value={f.since_year} onChange={set("since_year")} />
        </Field>
        <Field label="List order" error={errors.sort_order} hint="Lower comes first, unless a schedule says otherwise">
          <input className="input" inputMode="numeric" value={f.sort_order} onChange={set("sort_order")} />
        </Field>
        <label className="adm-check adm-field--wide">
          <input type="checkbox" checked={f.is_original} onChange={set("is_original")} /> Vrindavan Original — a
          kitchen the town is known for
        </label>

        <h3 className="adm-section-title">Hours</h3>
        <Field label="Opens at" required error={errors.opens_at} hint="Same time in both if open 24 hours">
          <input className="input" type="time" value={f.opens_at} onChange={set("opens_at")} />
        </Field>
        <Field label="Closes at" required error={errors.closes_at} hint="May be after midnight, e.g. 01:00">
          <input className="input" type="time" value={f.closes_at} onChange={set("closes_at")} />
        </Field>
        <label className="adm-check adm-field--wide">
          <input type="checkbox" checked={f.is_sunday_off} onChange={set("is_sunday_off")} /> Closed on Sundays
        </label>

        <h3 className="adm-section-title">Where it is</h3>
        <Field label="Address" wide hint="Riders are sent here to collect">
          <textarea className="textarea" rows={2} value={f.address ?? ""} onChange={set("address")} />
        </Field>
        <Field label="Area">
          <input className="input" value={f.area ?? ""} onChange={set("area")} />
        </Field>
        <Field label="PIN code">
          <input className="input" inputMode="numeric" value={f.pin_code ?? ""} onChange={set("pin_code")} />
        </Field>
        <Field label="Latitude" error={errors.latitude} hint="From Google Maps; gives riders a map pin">
          <input className="input" inputMode="decimal" value={f.latitude} onChange={set("latitude")} />
        </Field>
        <Field label="Longitude" error={errors.longitude}>
          <input className="input" inputMode="decimal" value={f.longitude} onChange={set("longitude")} />
        </Field>

        <h3 className="adm-section-title">Registration</h3>
        <Field label="FSSAI licence" hint="Shown to guests on the kitchen's profile">
          <input className="input" value={f.fssai_license ?? ""} onChange={set("fssai_license")} />
        </Field>
        <Field label="GST number" hint="Never shown to guests">
          <input className="input" value={f.gst_number ?? ""} onChange={set("gst_number")} />
        </Field>

        <label className="adm-check adm-field--wide">
          <input type="checkbox" checked={f.is_active} onChange={set("is_active")} /> Active — its dishes can be
          ordered
        </label>
      </form>
    </Drawer>
  );
}

export default function KitchensPage() {
  const { data, error, loading, reload, setData } = useLoad(listKitchens);
  const [editing, setEditing] = useState(null);
  const notify = useNotice();
  const kitchens = data ?? [];

  const toggle = async (k, on) => {
    try {
      const row = await saveKitchen({ id: k.id, is_active: on });
      setData(kitchens.map((x) => (x.id === k.id ? row : x)));
      notify(on ? `${k.place_name} is on — its dishes are back on the menu` : `${k.place_name} is off — its dishes are off the menu`);
    } catch (e) {
      notify(e.message, "error");
    }
  };

  return (
    <>
      <PageHead title="Kitchens" sub="Partner kitchens, where their orders go, and when they cook.">
        <button type="button" className="btn adm-btn-action" onClick={() => setEditing({})}>
          Add kitchen
        </button>
      </PageHead>

      <LoadState
        loading={loading && !data}
        error={error}
        onRetry={reload}
        empty={data && !kitchens.length}
        emptyText="No kitchens yet. Add the first one."
      />

      {kitchens.length > 0 && (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Kitchen</th>
                <th>WhatsApp</th>
                <th>Hours</th>
                <th>Active</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {kitchens.map((k) => (
                <tr key={k.id} className={k.is_active ? "" : "is-off"}>
                  <td className="adm-cell-main">
                    <span className="adm-row">
                      {k.cover_url ? (
                        <img className="adm-thumb" src={k.cover_url} alt="" loading="lazy" width={40} height={40} />
                      ) : (
                        <span className="adm-thumb adm-thumb--none" aria-hidden="true" />
                      )}
                      <span>
                        <strong>{k.place_name}</strong>
                        <small>
                          {[k.is_original && "Vrindavan Original", k.owner_name, k.area].filter(Boolean).join(" · ") ||
                            "—"}
                        </small>
                      </span>
                    </span>
                  </td>
                  <td data-label="WhatsApp" className="adm-mono">
                    {k.whatsapp_number}
                  </td>
                  <td data-label="Hours">
                    {hours(k)}
                    {k.is_sunday_off && (
                      <>
                        {" "}
                        <Badge tone="gold">Sun off</Badge>
                      </>
                    )}
                  </td>
                  <td data-label="Active">
                    <Switch checked={k.is_active} label={`${k.place_name} active`} onChange={(on) => toggle(k, on)} />
                  </td>
                  <td className="actions">
                    <button type="button" className="btn btn-ghost adm-btn-sm" onClick={() => setEditing(k)}>
                      Edit
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <KitchenForm
          initial={editing}
          onClose={() => setEditing(null)}
          onSaved={(row) => {
            setData(
              editing.id ? kitchens.map((x) => (x.id === row.id ? row : x)) : [...kitchens, row].sort((a, b) => a.place_name.localeCompare(b.place_name)),
            );
            setEditing(null);
          }}
        />
      )}
    </>
  );
}
