# ocu-workspace-files Specification

## Purpose

Provide the actual chat-mounted Files workspace sidebar with honest lifecycle states, safe previews and independent browser evidence before full workspace controls land.

## Requirements

### Requirement: Flag-gated saved-chat Files panel

WorkspaceArtifact SHALL accept chatId and mount through minimal existing ChatControls hooks for a saved owner chat. An authenticated config flag SHALL control visibility and requests; missing/false or unsaveable IDs SHALL produce no workspace mount/request. A saveable unsaved chat MAY expose the workspace action, but SHALL first complete upstream persistence before mounting the Files consumer or making workspace requests. Workspace state SHALL use the existing chat-keyed store, not artifactContents. The Chat-owned producer SHALL be the sole describe/listing reconciliation owner; the panel SHALL consume that state and delegate data commands instead of owning a second fetch path. Closing retires consumer frames and preview timers while the active-chat producer may continue closed-panel discovery; switching chats retires both owners' obsolete work. Late data SHALL never change another chat. Native Artifact behavior SHALL remain unchanged.

#### Scenario: Disabled and temporary isolation

- **WHEN** the feature is disabled or the chat is temporary/local/channel/default
- **THEN** no workspace entry or mounted workspace appears and no workspace request is issued

#### Scenario: Unsaved action is not an unsaved consumer

- **WHEN** a saveable chat has no saved id and the workspace action is activated
- **THEN** persistence completes before Files mounts and no workspace request carries the empty id

### Requirement: Honest Files state and actions

The panel SHALL render distinct unavailable/loading/ready/empty/error/stopped/disconnected UI. Describe SHALL determine actions and base_url; listing SHALL come through the authorized proxied outputs route. Failed requests SHALL not become empty success. Only explicit permitted Launch SHALL start a sandbox; stopped files SHALL remain browsable. Retry/Reconnect SHALL not silently launch.

#### Scenario: A-T10 states

- **WHEN** listing is empty, paginated, inaccessible or service unavailable, and runtime is stopped/disconnected
- **THEN** each state has a visible explanation and its permitted action, pagination has More, and existing loaded files are not silently lost on a failed refresh

### Requirement: Identity-coherent selection and preferences

Selection SHALL use file_id and revision, survive rename and reject late generations. Partial/error/incoherent listings SHALL not establish deletion. When complete authorized enumeration proves the selected identity absent, the panel SHALL return to the list, show a notice and clear selected_file_id in prefs without dropping known view/open preferences. Accepted selected-content changes SHALL refresh previews by path plus revision, not mtime or object identity. Unchanged selected content and unrelated file updates SHALL preserve active iframe identity. Restored Office selection and returns from unavailable runtime views SHALL establish one live handshake with the existing bounded ready/result protocol.

#### Scenario: Selected file deleted

- **WHEN** the selected file is absent from a complete successful reconciliation
- **THEN** selection clears with a visible notice and prefs selected_file_id is explicitly cleared
- **AND** an incomplete later-page listing never triggers that clearing

#### Scenario: Changed and unchanged content

- **WHEN** reconciliation changes the selected file's path/revision, or changes only another file
- **THEN** the former reloads the selected preview while the latter preserves its iframe element and connection
- **AND** an Office selection restored from prefs reaches actual rendered content rather than an unarmed preview shell

### Requirement: Separate generated and Office preview trust

Generated HTML/SVG/XML not marked too_large SHALL load its canonical current-chat cookie URL in an iframe fixed to allow-scripts allow-forms. Office SHALL use the merged restricted preview protocol in a separate trusted iframe fixed to allow-scripts allow-same-origin allow-forms. Parent responses SHALL be validated by source/origin/schema/chat/file/generation and stale responses ignored. User iframe settings SHALL not widen either policy. A file marked too_large or unsupported_name SHALL load neither iframe, whatever its type. Corrupt/unsupported Office SHALL yield a visible per-file state and usable parent-owned download fallback, not blank success.

#### Scenario: Real Office consumer

- **WHEN** valid and corrupt Office files are selected through the actual WebUI sidebar
- **THEN** the real OCU renderer reports current-generation ready/error, valid content is visible and failure exposes a working parent download
- **AND** wrong-source, wrong-chat and stale results cannot change current selection

#### Scenario: A-T01 three open paths

- **WHEN** generated HTML and scripted SVG open via the sidebar (including an ordinary recognized message click), an explicit modified new-tab message-link gesture, and a directly entered file URL while the user enables same-origin sandbox settings
- **THEN** script and inline CSS/data-image work but storage/parent-token access remains blocked and the execution origin is opaque
- **AND** relative stylesheet retrieval receives401 as the documented limitation, without widening the sandbox or granting credentials

#### Scenario: Office frame does not complete

- **WHEN** the Office frame never becomes ready within10 seconds or never reports a terminal selection result within30 seconds of dispatch
- **THEN** the panel retires that frame generation and shows a timeout error, parent download and explicit Retry
- **AND** late success cannot dismiss the timeout, and close/change/unmount clears both owned deadlines

### Requirement: Executable component and browser proof

Vitest SHALL exercise actual component state/lifecycle using the approved DOM runtime without weakening coverage thresholds. Playwright SHALL exercise the actual WebUI route through the existing proxy and deterministic real-chat fixtures, including the real merged Office SPA. Screenshots and zero unexpected console errors SHALL accompany A-T01/A-T10. Required harness prerequisites SHALL fail visibly rather than skip; owned services SHALL be stopped after verification.

The owned browser frontend SHALL keep mutable dependency-compilation state beneath its run-owned scratch, separate from the default frontend and other verification runs. Starting, using or cleaning up that frontend SHALL NOT overwrite or remove another frontend's dependency cache. An enabled harness without its required private cache location SHALL fail explicitly before serving rather than fall back to shared state.

#### Scenario: Repeatable verification

- **WHEN** make verify-ui runs with its documented local or CI prerequisites
- **THEN** A-T01/A-T10 run, evidence is saved and no closed panel retains owned work or process

#### Scenario: Existing dummy backend is not reused

- **WHEN** default dev-bg is already running with an unrelated or dummy OCU URL
- **THEN** workspace verification starts its own isolated configured backend/Vite pair and proves owner-chat describe plus real Office asset readiness through its proxy
- **AND** it stops only its owned services without changing or relying on the existing pair

#### Scenario: Reused frontend survives another dependency generation

- **WHEN** an owned browser run compiles a different dependency generation while a default frontend remains alive, and the default frontend subsequently rebuilds its module graph
- **THEN** the default page evaluates one coherent dependency generation without duplicate selection registration and renders successfully
- **AND** the owned run removes only its private cache during cleanup, preserving the default frontend's cache and existing browser assertions

#### Scenario: Missing private cache prerequisite

- **WHEN** the isolated browser frontend is enabled without its required private cache location
- **THEN** configuration fails with an actionable error before a frontend is served
- **AND** it does not create or use the default dependency cache as a fallback

### Requirement: Loaded workspace files have deterministic display rows

The display model SHALL build a folder hierarchy from the slash-separated relative paths of the loaded files. Each distinct nonempty directory prefix SHALL produce one folder row carrying its full path, its last segment as display name and its depth (segment count minus one). Rows SHALL be ordered depth-first: under each folder, and at the root, all child folders by display name, then all files by display name. A three-level directory SHALL produce three nested folder rows. Leading or doubled slashes SHALL NOT create empty directory segments; path case SHALL remain distinct. File rows SHALL carry the original file, its last path segment as display name (or its `name` when the path has no segment), its depth (number of directory segments) and its parent directory path (empty for root files). File identity SHALL remain `file_id`, folder identity its full directory path. Input records and input ordering SHALL NOT be mutated. Rows SHALL NOT carry loaded-file counts.

Ordering SHALL be recomputed with code-unit lexicographic comparison of display names. Comparison SHALL NOT depend on host locale.

A row SHALL be hidden by collapse exactly when one of its proper ancestor folders is collapsed. Ancestors SHALL be computed on whole path segments, so collapsing `a` hides `a/b` and its files but not `ab`. A collapsed folder row itself SHALL remain visible.

#### Scenario: Nested, same-name and root files

- **WHEN** loaded files include root files and files in two directories, including a three-level path and equal basenames in separate directories
- **THEN** each directory prefix has exactly one folder row at its depth, folders precede files at every level, each file retains its own identity, display name and parent path, and root files follow root folders

#### Scenario: Empty and redundant path separators

- **WHEN** input is empty, root-only, contains a leading or doubled slash, or contains directories differing only in case
- **THEN** output respectively is empty, has only depth-zero file rows, contains no empty directory segment, or keeps the two case-distinct folder rows

#### Scenario: Another loaded page preserves prior file identities

- **WHEN** a second page is appended to the previously loaded files
- **THEN** every earlier file retains its identity, name and parent, folder rows are added only for new prefixes, and new files participate in the same deterministic ordering

#### Scenario: Collapse hides by ancestry

- **WHEN** an intermediate folder is collapsed in a tree that also has a sibling folder whose name extends it as a prefix
- **THEN** every deeper folder and file under the collapsed folder is hidden, the collapsed folder row and the sibling folder's rows stay visible

### Requirement: Workspace display kinds use broker type and MIME

The pure classifier SHALL return one of `web`, `image`, `document`, `sheet`, `slides`, `code` or `other`, from case-insensitive broker `type` and the media type portion of `mime`. HTML/SVG/XML SHALL be web; image formats image; DOCX/PDF/text/Markdown document; XLSX/CSV/TSV and the broker `spreadsheet` type sheet; PPTX slides; JSON/scripts/source files code. A recognized MIME SHALL take precedence over broker type; unrecognized MIME SHALL fall back to a recognized type. Unknown or empty classification inputs SHALL yield other when neither field is recognized. Display classification SHALL NOT change preview or editing eligibility and SHALL NOT infer a different identity from filenames.

#### Scenario: Kinds and media-type normalization

- **WHEN** representative files for all seven kinds include uppercase type/MIME values, `text/html; charset=utf-8`, and unknown/empty values
- **THEN** each known file yields its specified kind regardless of case or MIME parameters, and unknown/empty inputs yield other

#### Scenario: Broker TSV metadata and independent fallbacks

- **WHEN** a file has type `spreadsheet` and MIME `text/tab-separated-values`, only that MIME is recognized, or only that type is recognized
- **THEN** its display kind is `sheet` in each case without relying on its filename
- **AND** a conflicting recognized MIME retains precedence over `spreadsheet`, including a recognized image MIME
- **AND** CSV/XLSX remain `sheet` and unrelated unknown type/MIME pairs remain `other`

#### Scenario: TSV icons do not grant Office capabilities

- **WHEN** the mounted Files panel displays and selects a broker TSV classified as `sheet`
- **THEN** its list and selected-file icons use the sheet kind while identity and download target remain unchanged
- **AND** the display mapping alone grants no Office preview or edit action

### Requirement: Grouped workspace rows form an accessible local file tree

The Files list SHALL render the display rows as an explorer tree: each row indented by its depth with decorative indent guides, root rows unindented, and a flat listing having no folder row. A folder row SHALL be a real button with a chevron, a decorative folder icon and its segment name; its accessible name SHALL start with a word such as `Folder` followed by its full directory path, and its `aria-expanded` SHALL reflect local collapse. Folders SHALL start expanded. Collapse SHALL hide the folder's descendants without requests, persist only for the open panel and reset after closing/reopening; it SHALL NOT change file selection or another chat.

Each file row SHALL be a whole-row button with an empty chevron slot so names align with folder names, a decorative kind icon and a truncated display name with full-path tooltip; it SHALL NOT show the file size, except that a file marked too_large SHALL keep its muted size beside its too-large marker. Its accessible name SHALL remain exactly `file.name || file.path`, excluding icon and marker. No added non-file button SHALL introduce a file-name accessible label that collides with existing substring row selectors. Rows SHALL use existing theme-aware utilities, approximately 28 px height, 16 px kind and folder icons, rounded hover/selected backgrounds and visible keyboard focus. Selected rows SHALL retain `aria-pressed=true` and a visible selected style hook. The existing selection callback and selected Office re-click preview restart SHALL remain unchanged.

Accepted listing metadata for an existing `file_id` SHALL update its displayed glyph to the current display kind without requiring reselection or replacing the selectable row element. Its selection and accessible name SHALL remain coherent with the current file. An in-place kind transition that does not move the row SHALL preserve focused-row continuity. Display updates SHALL NOT change classification rules or preview/edit eligibility.

#### Scenario: Nested and flat listings

- **WHEN** loaded files contain two directories, a three-level directory and root files, or instead contain only roots
- **THEN** the former shows nested folder rows with increasing indentation, kind icons and no row sizes other than too_large rows, while the latter has no folder row
- **AND** existing accessible file names and selected-file identity remain unchanged

#### Scenario: Local collapse does not request or retarget

- **WHEN** an intermediate folder is collapsed and expanded, then the panel is closed and reopened or changes chat
- **THEN** all its descendant rows hide/reappear without a request or selection change, and the new panel/chat begins expanded

#### Scenario: Stable identity crosses display kinds on refresh

- **WHEN** an accepted refreshed listing keeps a selected file's `file_id` but changes its path and type/MIME to a different display kind
- **THEN** its actual displayed SVG changes to the new kind and agrees with its current kind metadata without another selection action
- **AND** the same selectable row retains its selection, updates its accessible name and keeps focus when its position is unchanged
- **AND** the existing classifier, hierarchy, selected-file presentation and preview/edit policy remain unchanged

### Requirement: File tree preserves pagination and preview space

More files SHALL remain a named, muted full-width control after the loaded rows of the tree column, present only when another page exists and disabled while busy; it SHALL invoke the existing pagination action. The tree SHALL scroll independently within its column. Without an open file the tree SHALL use the full width and height of the Files area; with open files it SHALL occupy the left column and SHALL NOT be capped to a fraction of the panel height. Header presentation, iframe authority and protocol SHALL remain unchanged.

#### Scenario: Selection and another page

- **WHEN** a row is clicked, clicked again for an already selected Office file, or More files is activated
- **THEN** the existing respective selection/restart/pagination behavior occurs without duplicate actions
- **AND** the tree column scrolls independently while the opened file keeps the full column height, More files is absent without a cursor and disabled during its request

#### Scenario: Browser proof uses real nested fixtures

- **WHEN** the browser harness creates the nested-list scenario chat and opens Files in light and dark themes
- **THEN** it asserts nested folder rows, depth indentation, collapse/expand of an intermediate folder and selection styling, captures both screenshots and has zero unexpected console/page errors
- **AND** existing browser selectors and A-T01 generated-content isolation continue to pass

### Requirement: Selected file has a compact metadata and download bar

The selected region SHALL retain the accessible name `Selected workspace file`. Its one-row hairline-bordered bar SHALL show a decorative kind icon consistent with the list, a medium-weight truncated filename with full-name tooltip, muted directory only for nested files, and muted canonical formatted size. It SHALL use existing theme-aware compact row utilities and leave action space on the right. The icon download action SHALL remain an anchor with the unchanged URL, download filename and accessible name `Download <name>`, plus a tooltip; a file marked unsupported_name has no URL and SHALL show no download action. It SHALL NOT add a filename-labelled button or another action.

#### Scenario: Root and nested selected metadata

- **WHEN** a root file or nested file is selected
- **THEN** the bar shows its display basename, kind and formatted size, with the full directory only for the nested file
- **AND** its download link retains the original href, download attribute and accessible name; long names remain available through the tooltip

### Requirement: Selected preview is framed without changing preview behavior

The preview surface below the bar SHALL be rounded, bordered and clipped at its corners, and fill remaining height; its iframe SHALL have no border of its own. Generated-content and Office iframe sandbox, source and title values SHALL remain identical to the accepted reference. Preview selection, keyed lifecycle, message validation and deadlines SHALL remain unchanged. Office pending status SHALL retain its existing text and `role="status"`, with a decorative spinner; failure SHALL retain its status text/role and `Retry Office preview` action in a styled error block. Unsupported files, and files marked too_large with a status text naming the preview size limit, SHALL show a centered decorative kind icon, existing status text and a download action styled as a button. This secondary action SHALL be an anchor named `Download`, without the filename, so the single existing `Download <name>` link selector remains unambiguous. It SHALL perform the same download, not add an open/copy/revision action. A file marked unsupported_name SHALL show the icon and a status text explaining that the name cannot be opened here, without a download action.

#### Scenario: Generated, Office and unsupported branches

- **WHEN** generated content, a connecting/rendering/failed Office file, or an unsupported file is selected
- **THEN** the respective existing branch renders inside the framed surface, pending Office status has a spinner and failure has the unchanged retry action
- **AND** retry retains its original frame restart behavior, downloads remain available and unsupported content retains its status role

#### Scenario: Browser presentation and isolation

- **WHEN** a selected HTML file and an unsupported file are viewed in light and dark themes
- **THEN** four screenshots show the bar and framed surface without horizontal overflow, with remaining height available to the preview
- **AND** existing selectors and A-T01 opaque-origin behavior pass with zero unexpected console/page errors

### Requirement: Repeatable identity-transition browser case

The A-T10 identity-transition browser case SHALL start from the state it asserts on: before its first assertion it SHALL restore the stub scenario rows of the `deleted` and `partial` chats to the values the harness provisioned and SHALL reset the persisted sidebar preferences of those two chats to the empty object through the workspace preferences endpoint, so that a run repeated against one owned stack observes the same initial listing and selection as the first run. The case's transitions and assertions SHALL stay unchanged.

#### Scenario: Repeated run against one owned stack

- **WHEN** A-T10 runs a second time against the same owned stack after a previous run left the `deleted` chat on `deleted_after`, the `partial` chat on `partial_after`, and a persisted selection
- **THEN** the case restores the rows and clears the selection before asserting, finds `report.html` in both chats, and passes

#### Scenario: First run on a fresh stack

- **WHEN** A-T10 runs once on a freshly provisioned stack
- **THEN** the reset writes the provisioned rows and empty preferences, and the case asserts the same states and screenshots as before

### Requirement: Unsupported-name workspace files are listed without actions

The workspace sidebar SHALL list an entry marked `unsupported_name` with its display name and an "Unsupported name" marker, SHALL offer no Office, preview or download action for it, and SHALL explain on selection that the name cannot be opened here. A listing entry whose `unsupported_name` is present and not a boolean, or whose URL is null while it is not marked unsupported, SHALL make the listing invalid.

#### Scenario: Unsupported entry in the sidebar

- **WHEN** a listing contains a normal file and an entry marked `unsupported_name` with a null URL
- **THEN** both rows are shown, the unsupported row carries the marker and no action, and selecting it shows the explanation without a download link

#### Scenario: Malformed marker

- **WHEN** a listing entry has a non-boolean `unsupported_name`, or a null URL without the marker
- **THEN** the listing is rejected as an invalid response

### Requirement: Opened files show beside the tree in tabs

In the Files view, opening a file SHALL split the Files area into the tree column on the left and an opened-file column on the right. The right column SHALL start with a tab list named `Open files` holding one tab per opened file in opening order, each with a decorative kind icon and its display name, and SHALL then show the `Selected workspace file` region filling the remaining height. The active tab SHALL be the persisted selection; activating a tree row or a tab SHALL use the existing selection action. A selection made elsewhere (restored preferences, a chat link) SHALL appear as a tab. Tabs SHALL be `role="tab"` elements, not buttons; no tab control SHALL carry a file name in a button's accessible name. Tabs whose file is no longer in the loaded listing SHALL be removed without a request. The tab list SHALL last for the open panel only. Browser and Terminal SHALL keep replacing the whole Files area at full width, and returning to Files SHALL show the same tabs.

#### Scenario: Open, add and switch

- **WHEN** a user clicks one file in the tree, then another, then the first tab
- **THEN** the area splits on the first click, a second tab is added and activated on the second, and the first file becomes the selection again on the tab click, each through the existing selection action and preference write

#### Scenario: Runtime views and restored selection

- **WHEN** a panel opens with a persisted selection, then the user switches to Browser and back to Files
- **THEN** the selection appears as the active tab beside the tree, Browser takes the full sidebar width without the tree, and the tab is still open after returning

### Requirement: Closing tabs keeps selection and Office edits coherent

Closing an inactive tab SHALL only remove it. Closing the active tab SHALL activate its right neighbour, else its left neighbour; closing the last tab SHALL clear the selection in the store and write `selected_file_id: null` through the existing preferences endpoint, and the tree SHALL return to full width. Each close control SHALL be a button named `Close tab`. Closing or switching away from the tab of an open Office editor SHALL go through the existing Office leave guard. A finished departure SHALL continue the close or switch whatever its save outcome, showing the existing result notice, as selecting another file does today. A departure superseded by a later guarded action SHALL drop the earlier action and perform the later one; a departure cancelled by closing the editor SHALL leave the tab and selection unchanged. When reconciliation clears the selection because the selected file is proven absent, the other tabs SHALL stay, none SHALL be activated automatically and the opened-file column SHALL state that no file is selected. Inactive tabs SHALL NOT keep an editor or preview alive. The close control SHALL carry no file name; it SHALL be described by its tab.

#### Scenario: Close order and last tab

- **WHEN** three tabs are open with the middle one active and the user closes it, then closes the remaining tabs
- **THEN** the right neighbour becomes active, and after the last close no file is selected, the preferences write carries `selected_file_id: null`, and the tree fills the area

#### Scenario: Open Office editor

- **WHEN** an Office editor is open in the active tab and the user closes that tab or activates another tab, and the departure finishes with a failed save
- **THEN** the leave guard runs before the change, the change completes and the result notice is shown

#### Scenario: Superseded and cancelled departures

- **WHEN** the user closes the editor's tab and, while that departure is pending, either activates another tab or uses Close editor
- **THEN** with the tab activation the closed tab stays open and the activated tab becomes the selection; with Close editor the tab and the selection stay unchanged

#### Scenario: Selected file deleted while other tabs are open

- **WHEN** two tabs are open and a complete reconciliation proves the active file absent
- **THEN** its tab is removed, the other tab stays inactive, no file is selected, no additional preference write occurs and the opened-file column states that no file is selected

### Requirement: The tree column is resizable and can be hidden

While files are open, the tree column SHALL have a keyboard- and pointer-operable vertical separator named `Resize file tree`, clamped so the tree keeps a minimum width and the opened-file column keeps at least 200 px, also after the outer panel shrinks; the width SHALL last for the open panel. Opening the first tab, closing the last tab and hiding or showing the tree SHALL NOT remount the tree, so its scroll position, focus and collapse state remain. A toggle in the tab bar named `Hide file tree` or `Show file tree`, with `aria-expanded` reflecting visibility, SHALL hide and show the tree column without closing tabs. When the last tab closes, the tree SHALL be visible again at full width. Existing panel separators SHALL keep their names.

#### Scenario: Resize and hide

- **WHEN** a user moves the separator with the arrow keys, hides the tree, then shows it again
- **THEN** the tree width changes within its bounds, hiding gives the opened file the full width with the tabs unchanged, and showing restores the tree at its width and scroll position

#### Scenario: Narrow sidebar

- **WHEN** a file is open in a sidebar at its minimum width or on a 390 px viewport
- **THEN** the opened-file column is at least 200 px wide and its selected-file bar does not overflow horizontally

### Requirement: Common workspace files preview in the sidebar

A servable selected file SHALL display in the sidebar according to its MIME essence and broker type, never its display kind or filename. PNG, JPEG, GIF, WebP and BMP SHALL display in an image element loading the canonical current-chat revision URL. PDF SHALL display one page at a time in WebUI's PDF viewer loading the same URL. Broker types markdown, code, text, spreadsheet, audio and video with a MIME not refused by the embedded preview SHALL display through the Files-only preview frame, with the same fixed sandbox and parent validation as Office. Office and generated routing SHALL take precedence and remain unchanged. Any other file SHALL show the download fallback. A file marked too_large or unsupported_name SHALL show the download fallback without loading its bytes. A failed load SHALL leave a visible failure, distinct from an unsupported file, and a working parent download; so SHALL an `unsupported` or `missing` frame state for such a file. A revision change SHALL reload the display, and a change to another file SHALL NOT. Office editing SHALL stay limited to Office types.

#### Scenario: Image and PDF

- **WHEN** PNG, JPEG and PDF files are selected
- **THEN** each displays in the sidebar from its revision URL, with no embedded frame

#### Scenario: Text and media

- **WHEN** Markdown, plain text, CSV, JSON, source code, audio and video files are selected
- **THEN** each displays in the Files-only frame with the fixed sandbox, and Office editing is not offered

#### Scenario: Isolation is unchanged

- **WHEN** an SVG, HTML or XML file is selected, including XML with broker type code, or a file with another `+xml` MIME type
- **THEN** generated content stays in the opaque iframe, and the `+xml` file shows the download fallback

#### Scenario: Over the limit

- **WHEN** a PNG, PDF or text file is marked too_large or unsupported_name
- **THEN** the download fallback shows and no file bytes are requested

#### Scenario: Unreadable file

- **WHEN** an image or PDF fails to load, or the frame reports error, unsupported or missing for a text file
- **THEN** a visible failure and the download remain available

#### Scenario: Switching files

- **WHEN** selection moves across Office, text, image and PDF files
- **THEN** only the newest selection controls the display and no earlier timer or result changes it

### Requirement: Browser checks respect the current workspace's automatic opening and file restoration

Workspace Files browser helpers SHALL synchronize with the target chat before deciding whether to open its panel. They SHALL leave an automatically opened panel open and use at most one ordinary activation of the workspace entry when opening is necessary.

#### Scenario: The initial workspace listing races the opening decision

- **WHEN** the target workspace becomes nonempty during navigation
- **THEN** the check obtains its visible Files panel without toggling an already open panel closed
- **AND** a closed workspace that needs manual opening remains reachable

#### Scenario: The previous Drawio selection is restored on the same stack

- **WHEN** the file loads during restoration or on first selection
- **THEN** the check observes the current navigation's successful granted file response for the expected chat, file and revision
- **AND** it still verifies the opaque sandbox, canonical download and absence of viewer requests

#### Scenario: No matching granted file response arrives

- **WHEN** the expected read is missing or only another file or revision succeeds
- **THEN** the browser check fails within the existing time limit
