## ADDED Requirements

### Requirement: The sidebar proof belongs to the selected document

When the sidebar switches from HTML to SVG, each browser assertion of SVG isolation SHALL require the proof text to belong to the active SVG document. A changed frame title or matching text in an HTML document SHALL NOT suffice.

#### Scenario: A reused frame still displays the prior HTML document

- **WHEN** the frame is titled diagram.svg but page.html still contains the expected proof
- **THEN** the SVG proof check cannot pass on the HTML document
- **AND** the check succeeds once the SVG document contains the expected proof
