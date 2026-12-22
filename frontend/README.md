# Magnus Ledger frontend

This is a standalone, dependency-free frontend. Running `main.py` with
FastAPI/Uvicorn serves this frontend at `/`, alongside the existing API.
Sign in with an existing ledger account.

API requests use the frontend's same origin, so no API URL setting is needed.

On startup, the backend adds the standard branch list to the database when a
branch is missing. The existing branch dropdowns load these database entries;
additional branches can still be added from **Settings**.

The authenticated `/branch/list` and `/asset-type/list` endpoints provide the
real database IDs and names. The frontend loads these automatically for branch
and asset-type selections. Admins can add missing branches and asset types from
**Settings**; IDs are assigned by the database and names are saved in capitals.
Previously saved browser-only catalog names are imported into the database on
the next sign-in, preserving the names while replacing guessed IDs with actual
database IDs.

The UI uses `/user/login`, `/user/list`, `/user/add`, `/user/password`,
`/user/delete`,
`/asset/list`, `/asset/add`, and `/asset/count`. `/asset/count` reports saved asset
records. The Assets tab also displays editable manual branch counts separately
from saved records. Select a branch in its Mobile/Laptop report to view and edit
only that branch's manual totals, using `/asset/manual-counts` and
`/asset/manual-count`.
Administrators can select **ALL** in the branch report to view combined saved
and manual totals across every branch. The combined manual total is view-only.
Administrators assign each new user to a branch in **Users**. Branch users
open directly to **Assets** and can access only that tab; the API limits their
asset list and additions to their assigned branch.
Branch users use a compact header without the left sidebar, while administrators
keep the full sidebar navigation.
The interface uses the light theme.
The admin Users panel lists branch usernames and their branches. Passwords are
never listed; admins can set a new password, which is stored as a hash, or
delete a branch login. Deleting a login does not remove its assets. Asset list
responses omit asset IDs, so the frontend does not offer asset deletion.
The report and CSV are calculated from assets visible to the signed-in account;
they are not a counted-versus-entered reconciliation.
The Assets table provides a dropdown filter for every column, in addition to
the text search field.

Device, IMEI, and warranty details are captured with the in-app camera and
analyzed by Gemini 3.5 Flash-Lite; there is no image upload or gallery picker.
Device photos can fill the device name, RAM, and ROM when clearly visible.
RAM and storage accept values beyond a preset list and can be saved for laptops
when captured. If Gemini 3.5 Flash-Lite returns a temporary 503 error, analysis
retries with Gemini 3.6 Flash.
IMEI photos fill both IMEI fields when both numbers are visible. Image analysis
shows progress and a final result before returning to the form. This requires
`AI_API_KEY`; the app has no local OCR engine or OCR fallback.

Asset records include SIM holder, SIM number, and warranty expiry. Startup adds
these columns to existing asset tables when needed.
