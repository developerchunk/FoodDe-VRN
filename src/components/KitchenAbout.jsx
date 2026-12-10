import Sheet from "./Sheet";
import { KitchenStatus, KitchenTags, MapLink } from "./KitchenHero";
import { BuildingIcon, CheckIcon, ClockIcon, ShieldIcon } from "./Icons";

/**
 * Everything a guest might want to know before trusting a kitchen with their
 * dinner: its story, what it does differently, where it is, when it cooks, and
 * its food-safety licence. Only what the admin has filled in is shown; an
 * empty line is left out rather than padded.
 */
export default function KitchenAbout({ kitchen, open, onClose }) {
  if (!kitchen) return null;
  return (
    <Sheet open={open} title="About this restaurant" onClose={onClose}>
      <div className="k-about">
        {kitchen.coverUrl && <img className="k-about__cover" src={kitchen.coverUrl} alt="" />}
        <KitchenTags kitchen={kitchen} />
        <h3 className="k-about__name">{kitchen.name}</h3>
        {kitchen.cuisines.length > 0 && <p className="k-about__cuisines">{kitchen.cuisines.join(" · ")}</p>}
        {kitchen.about && <p className="k-about__story">{kitchen.about}</p>}

        {kitchen.highlights.length > 0 && (
          <ul className="k-about__points">
            {kitchen.highlights.map((h) => (
              <li key={h}>
                <CheckIcon /> {h}
              </li>
            ))}
          </ul>
        )}

        <dl className="k-about__facts">
          {(kitchen.address || kitchen.area || kitchen.mapUrl) && (
            <div>
              <dt>
                <BuildingIcon size={16} /> Address
              </dt>
              <dd>
                {kitchen.address && kitchen.address.includes(kitchen.area)
                  ? kitchen.address
                  : [kitchen.address, kitchen.area].filter(Boolean).join(", ")}
                <MapLink kitchen={kitchen} className="k-about__map" />
              </dd>
            </div>
          )}
          <div>
            <dt>
              <ClockIcon size={16} /> Hours
            </dt>
            <dd>
              <KitchenStatus kitchen={kitchen} />
              {kitchen.sundayOff && <span className="k-about__note">Closed on Sundays</span>}
            </dd>
          </div>
          {kitchen.sinceYear && (
            <div>
              <dt>
                <ClockIcon size={16} /> Serving since
              </dt>
              <dd>{kitchen.sinceYear}</dd>
            </div>
          )}
          {kitchen.fssai && (
            <div>
              <dt>
                <ShieldIcon size={16} /> FSSAI licence
              </dt>
              <dd className="k-about__mono">{kitchen.fssai}</dd>
            </div>
          )}
        </dl>

        <p className="k-about__foot">
          Every restaurant on In Room Dining is chosen for its hygiene, food quality and taste.
        </p>
      </div>
    </Sheet>
  );
}
