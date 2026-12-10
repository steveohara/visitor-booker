// pdf.config.mjs: constants shared by everything that touches the combined
// Help PDF.
//
// WHY THIS FILE EXISTS
// The PDF is produced by scripts/build-pdf.mjs and linked to from the search
// box by src/components/SearchWithPdf.astro. Both must agree on the file name,
// or the download link would point at a file that was never written. Keeping
// the name in one module means they cannot drift apart. (Same method as the
// OKR Manager help site, which this was copied from.)

/** PDF_FILENAME is the name of the PDF written into the built Help root. */
export const PDF_FILENAME = 'visit-booker-help.pdf'

/** PDF_TITLE is the document title shown on the cover and in PDF viewers. */
export const PDF_TITLE = 'Visit booker Help'
