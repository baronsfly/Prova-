# NexA Universal — Third-party technologies and acknowledgements

Initial register — 2026-12-02. Based on documented project history and actual use reported during development; not a complete audit of the current source tree or installed versions.

## Application libraries, services and technologies

| Technology | Contributor / project | Function in NexA | Evidence / status |
| --- | --- | --- | --- |
| Supabase | Supabase | Cloud database, authentication and synchronization | Reported in use; current SDK version and license notices to verify |
| PostgreSQL | PostgreSQL Global Development Group | Database technology underlying Supabase | Indirect service technology; no bundled PostgreSQL dependency asserted |
| Electron | Electron project and contributors | Desktop application | Desktop prototype reported in use; installed version and distribution notices to verify |
| Chromium | Chromium project and contributors | Browser engine bundled with Electron | Inherited through Electron; bundled notices to verify |
| Node.js | Node.js project and contributors | Runtime bundled with Electron | Inherited through Electron; bundled notices to verify |
| IndexedDB | W3C / web platform contributors | Local WebApp persistence | Existing technology documented in the M02 audit; web API, not a third-party package |
| PDF.js | PDF.js contributors | PDF rendering | Bundled under vendor/pdfjs; includes separate font and decoder notices |
| Tesseract.js | Tesseract.js contributors | Document OCR | Bundled worker, core and recognition data carry separate notices |
| Natural Earth | Tom Patterson, Nathaniel Vaughn Kelso and contributors | ADS-B Desktop basemap. Natural Earth HYP_LR_SR_OB_DR v2.0.0 (hypsometric tints, shaded relief, ocean bottom and drainages), converted from the supplied TIFF to a 5400 × 2700 overview and on-demand detail tiles at the original 16,200 × 8,100 resolution. Bundled locally; no fees, account, network request or additional library. | [Public domain; attribution optional](https://www.naturalearthdata.com/about/terms-of-use/). Basemap credited in ADS-B Track. |
| adsb.lol | adsb.lol contributors | Upstream open historical aircraft traces used by Desktop ADS-B through adsb.aero. | [Open Database License 1.0](https://www.adsb.lol/docs/open-data/historical). Credit shown with recorded traces. |
| adsb.aero | adsb.aero project | Desktop-only historical lookup over HTTPS on flight selection. Sends aircraft registration and a UTC departure window; no account, key, bundled dependency or background polling. | [Public API without authentication](https://adsb.aero/llms.txt). Uses historical adsb.lol data under ODbL 1.0. |
| mwgg/Airports | mwgg and contributors | Existing airport source. Desktop downloads its listing only when the user updates the airports used in the logbook and stores just those airports in the existing local cache. No account, fees or flight data in the request. | [MIT license](https://github.com/mwgg/Airports/blob/master/LICENSE) |
| OpenFreeMap Liberty | OpenFreeMap, OpenMapTiles and OpenStreetMap contributors | Online Desktop ADS-B basemap. HTTPS tile requests disclose the viewed map area and ordinary connection metadata. No route geometry or flight identity is sent to the map host. No subscription or API key. | [Terms](https://openfreemap.org/tos/), [privacy](https://openfreemap.org/privacy/) and [OpenStreetMap ODbL attribution](https://www.openstreetmap.org/copyright). |
| MapLibre GL JS 6.21.0 | MapLibre contributors | Bundled WebGL renderer and module worker in NexA Desktop. | BSD 3-Clause; copyright and bundled notices are listed below. |

## Bundled license texts

| Component | Local asset |
| --- | --- |
| MapLibre GL JS 6.21.0 | vendor/licenses/maplibre-gl-6.21.0.txt |
| OCR / LICENSE-core | vendor/ocr/LICENSE-core |
| OCR / LICENSE-data | vendor/ocr/LICENSE-data |
| OCR / LICENSE-tesseract | vendor/ocr/LICENSE-tesseract |
| OCR / worker.min.js.LICENSE.txt | vendor/ocr/worker.min.js.LICENSE.txt |
| PDF.js / LICENSE | vendor/pdfjs/LICENSE |
| PDF.js / cmaps/LICENSE | vendor/pdfjs/cmaps/LICENSE |
| PDF.js / standard_fonts/LICENSE_FOXIT | vendor/pdfjs/standard_fonts/LICENSE_FOXIT |
| PDF.js / standard_fonts/LICENSE_LIBERATION | vendor/pdfjs/standard_fonts/LICENSE_LIBERATION |
| PDF.js / wasm/LICENSE_JBIG2 | vendor/pdfjs/wasm/LICENSE_JBIG2 |
| PDF.js / wasm/LICENSE_OPENJPEG | vendor/pdfjs/wasm/LICENSE_OPENJPEG |
| PDF.js / wasm/LICENSE_PDFJS_JBIG2 | vendor/pdfjs/wasm/LICENSE_PDFJS_JBIG2 |
| PDF.js / wasm/LICENSE_PDFJS_OPENJPEG | vendor/pdfjs/wasm/LICENSE_PDFJS_OPENJPEG |
| PDF.js / wasm/LICENSE_PDFJS_QCMS | vendor/pdfjs/wasm/LICENSE_PDFJS_QCMS |
| PDF.js / wasm/LICENSE_QCMS | vendor/pdfjs/wasm/LICENSE_QCMS |

## Development tools and assistance

| Technology | Contributor / provider | Function |
| --- | --- | --- |
| Git | Git project and contributors | Local version control and checkpoints |
| Xcode | Apple | iOS/iPadOS development and compilation |
| ChatGPT / ChatGPT Work | OpenAI | Development assistance |
| Cursor | Cursor / Anysphere | Development assistance |

## Pending verification — do not publish as confirmed credits yet

- Capacitor, npm and Gradle: mentioned in project architecture documentation; confirm actual current configuration.
- Verify exact versions of the bundled PDF and OCR components.
- Apple Vision, Google ML Kit, Android Studio, Web Crypto API, Apple Keychain and Android Keystore: verify actual use in the current project, including the final M02 implementation.
- All other direct and transitive dependencies, native SDKs, fonts, icons, assets, bundled code and external services: inventory from the local source and build manifests.

## Acknowledgements text

NexA gratefully acknowledges the developers, open-source communities and technology providers whose work contributes to the development and operation of this application.

We believe that acknowledging the contributions of others is not only a licensing requirement, but also a fundamental principle of integrity, transparency and professional respect.

All third-party technologies remain the property of their respective copyright holders.

## Permanent maintenance rule

Use this register as the single maintained source for Settings → About → Acknowledgements & Licenses. Work and Cursor must verify actual versions, exact copyright holders and notices, license texts and redistribution obligations before publishing credits. Preserve all mandatory license files and notices in distributed packages; an in-app acknowledgement does not replace them. Recognize actual development tools voluntarily, distinguishing them from distributed libraries and services. No new or updated third-party technology without prior user authorization; update this register and the acknowledgements together with each authorized change. No source upload or modification of NexA 16.12. This initial register does not authorize changes to the application.

## Upstream license verification — 2026-12-02

The following references were checked against official project sources. They identify upstream licensing, not the versions or complete dependency notices in the current NexA build. No installed version has been inferred from an upstream release. Supabase service use is reported; the exact client SDK/package is not yet confirmed.

| Technology | Upstream license / terms | Attribution / project | Official reference |
| --- | --- | --- | --- |
| MapLibre GL JS 6.21.0 | BSD 3-Clause | MapLibre contributors | [License](https://github.com/maplibre/maplibre-gl-js/blob/v6.21.0/LICENSE.txt) |
| OpenFreeMap Liberty | Free public tiles under service terms; OpenStreetMap data under ODbL | OpenFreeMap, OpenMapTiles and OpenStreetMap contributors | [Attribution and terms](https://openfreemap.org/) |
| adsb.lol | ODbL 1.0 historical database | adsb.lol contributors | [Historical archive](https://www.adsb.lol/docs/open-data/historical) |
| adsb.aero | Public read-only API; upstream historical data ODbL 1.0 | adsb.aero / adsb.lol contributors | [API documentation](https://adsb.aero/llms.txt) |
| mwgg/Airports | MIT | mwgg and contributors | [Airport database and license](https://github.com/mwgg/Airports) |
| Natural Earth | Public domain. Attribution optional. | Tom Patterson, Nathaniel Vaughn Kelso and contributors | [Natural Earth terms](https://www.naturalearthdata.com/about/terms-of-use/) |
| Supabase JavaScript SDK (if used) | MIT | Copyright (c) 2020 Supabase | [LICENSE](https://github.com/supabase/supabase-js/blob/master/LICENSE) |
| PostgreSQL | PostgreSQL License | PostgreSQL Global Development Group; retain applicable notices if distributed | [License](https://www.postgresql.org/about/licence/) |
| Electron | MIT | Electron contributors; GitHub Inc. (2013–2020) | [LICENSE](https://github.com/electron/electron/blob/main/LICENSE) |
| Chromium | BSD-3-Clause main license plus bundled third-party licenses | The Chromium Authors (2015 in current root license) | [LICENSE](https://chromium.googlesource.com/chromium/src/+/main/LICENSE) |
| Node.js | MIT plus bundled third-party licenses | Node.js project and applicable copyright holders | [LICENSE](https://github.com/nodejs/node/blob/main/LICENSE) |
| IndexedDB | Web API; W3C specification document license, not a bundled package license | W3C and specification contributors | [Specification](https://www.w3.org/TR/IndexedDB/) |
| Git | GPL-2.0-only as principal project license; check component exceptions | Git contributors | [COPYING](https://github.com/git/git/blob/master/COPYING) |
| Xcode | Apple proprietary developer tool agreement | Apple | [Developer agreements](https://developer.apple.com/support/terms/) |
| ChatGPT / Work | Applicable OpenAI service terms, not an application library license | OpenAI | [Terms](https://openai.com/policies/terms-of-use/) |
| Cursor | Applicable Anysphere service terms, not an application library license | Anysphere | [Terms](https://cursor.com/terms-of-service) |

### Installed development and quality tools

Verified locally on 2026-12-03 against the installed package manifests and the root lockfile. Package license files are relative to each installed package directory.

| Technology | Installed version | Package license file | License | Upstream attribution | Official reference |
| --- | --- | --- | --- | --- | --- |
| fast-check | 4.11.0 | `LICENSE` | MIT | Copyright (c) 2017 Nicolas DUBIEN | [LICENSE](https://github.com/dubzzz/fast-check/blob/main/packages/packaged/LICENSE) |
| dependency-cruiser | 18.9.0 | `LICENSE` | MIT | Copyright (c) 2016–2026 Sander Verweij | [LICENSE](https://github.com/sverweij/dependency-cruiser/blob/main/LICENSE) |
| Vitest | 5.1.2 | `LICENSE.md` | MIT | Copyright (c) 2021–Present VoidZero Inc. and Vitest contributors | [LICENSE](https://github.com/vitest-dev/vitest/blob/main/LICENSE) |
| jscpd | 5.4.3 | Mac executable: jscpd-darwin-arm64/LICENSE (5.4.3) | MIT | Copyright (c) 2013–2024 Andrey Kucherenko | [Project and license](https://github.com/kucherenko/jscpd) |
| Knip | 6.50.0 | `LICENSE` | ISC | Copyright 2022–2026 Lars Kappert | [LICENSE](https://github.com/webpro-nl/knip/blob/main/LICENSE) |

### Distribution and outstanding checks

- MIT, ISC, BSD-3-Clause and PostgreSQL licenses are generally compatible with commercial distribution when the applicable conditions and notices are preserved. This is not a complete commercial licensing clearance for NexA.
- Retain Electron's distributed LICENSE and LICENSES.chromium.html (or their exact equivalents in the installed platform package), and the actual notices for its bundled components. See [Electron packaging example](https://www.electronjs.org/docs/latest/tutorial/snapcraft/).
- Git used only as a development tool does not make NexA GPL-licensed. Do not bundle it without a separate review.
- Service terms and developer tools are distinct from application dependencies. Review the applicable Supabase hosted-service terms separately; a client SDK license does not govern hosted service usage.
- For each confirmed installed package, record exact package name/version, direct/transitive relationship, distribution status, platform, copyright notice, full LICENSE/NOTICE files and applicable exceptions. Check lockfiles, native dependency manifests, vendored assets and actual release packages. Use local files for exact-version evidence; do not use the upstream main branch as proof of installed versions.
- Preserve the upstream full license texts from the exact installed versions in the distribution where required; these links and summaries do not substitute for those texts. Only publish confirmed credits in Settings; planned tools remain pending until introduced.
