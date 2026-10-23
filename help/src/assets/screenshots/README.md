# Screenshots

Drop screenshots of the running app in here as PNG or JPEG, then reference them from an MDX page like this:

```mdx
import { Image } from 'astro:assets';
import bookingForm from '../../assets/screenshots/booking-form.png';

<Image src={bookingForm} alt="The booking form, showing the name, phone number and party size fields" />
```

Using `astro:assets` (rather than a plain `<img>` tag) gets automatic resizing, `width`/`height` to avoid
layout shift, and a `.webp` conversion for free -- it needs the `sharp` package, which is already a
dependency of this help site (see `package.json`).

## Taking consistent screenshots

- Use a light-mode browser window at a normal desktop width (around 1280px) unless the page is
  specifically about the mobile layout.
- Crop to just the relevant card/sheet/panel rather than the whole browser window, so screenshots stay
  readable when scaled down in the docs.
- Blur or replace any real visitor names, phone numbers or photos with sample data before saving.
- Keep file names descriptive and kebab-case, e.g. `admin-block-a-slot.png`, `book-sheet-sms-optin.png`.

Screenshots and other images in this folder are committed to git (they're source material for the help
site), but the compiled site under `help/dist/` is not -- see `help/README.md`.
