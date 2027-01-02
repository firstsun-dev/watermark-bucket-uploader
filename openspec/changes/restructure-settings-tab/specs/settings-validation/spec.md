# Spec Delta

## Purpose

Defines which setting values are accepted, when and where problems are reported, and how rejected input is kept from breaking a working configuration.

## ADDED Requirements

### Requirement: Text edits are saved as a whole
Text and number inputs outside the Watermark section SHALL be saved once per edit: when the field loses focus, when Enter is pressed, or when settings close. While the user is typing, the saved value and uploads SHALL NOT change. An input without a changed value SHALL NOT cause a save.

#### Scenario: Upload while typing
- **WHEN** the saved endpoint is `https://old.example.com/`, the user has typed `https://a` of a new one, and an image is uploaded
- **THEN** the upload goes to `old.example.com`
- **AND** the saved endpoint is unchanged

#### Scenario: Leaving the field
- **WHEN** the user types a complete new endpoint and leaves the field
- **THEN** it is saved once and the next upload uses it

#### Scenario: Pressing Enter
- **WHEN** the user types an acceptable value, presses Enter and then leaves the field
- **THEN** the value is saved exactly once

#### Scenario: Closing with an acceptable edit
- **WHEN** the user types an acceptable bucket name and closes settings without leaving the field
- **THEN** the new name is saved and the next upload uses it

#### Scenario: Closing with a malformed edit
- **WHEN** the user types a malformed endpoint and closes settings without leaving the field
- **THEN** the previous endpoint stays saved and in use
- **AND** it is shown when settings open again

#### Scenario: No edit
- **WHEN** the user focuses a field, changes nothing, and leaves it or closes settings
- **THEN** nothing is saved

### Requirement: Other controls save immediately
Toggles, dropdowns, sliders and color pickers SHALL save when changed. Text inputs in the Watermark section SHALL keep saving while the user types, so that existing watermark behavior and its live preview are unchanged.

#### Scenario: Watermark text
- **WHEN** the user types in the watermark text field
- **THEN** the preview follows each change as before

### Requirement: Malformed values are not saved
When an edit breaks a field's format rule, the system SHALL keep the value saved before the edit and SHALL say at the field that the input was not saved. A text field SHALL always be clearable, including credentials.

#### Scenario: Malformed endpoint
- **WHEN** the saved endpoint is valid and the user types a malformed URL and leaves the field
- **THEN** the field shows an error that says the value was not saved
- **AND** uploads continue to use the saved endpoint

#### Scenario: Removing a credential
- **WHEN** the user clears the secret key and leaves the field
- **THEN** the empty value is saved and the old secret is no longer stored
- **AND** the field shows that a secret key is required

#### Scenario: Non-positive image limit
- **WHEN** the user enters `0`, `-5` or `12abc` as the maximum width or height and leaves the field
- **THEN** the field shows an error and the saved limit does not change

### Requirement: URL normalization
For the endpoint URL and the custom image URL, the system SHALL trim whitespace, add `https://` when no scheme is given, and end the saved URL with `/`. The visible text SHALL only be rewritten when an edit is saved.

#### Scenario: URL without a scheme
- **WHEN** the user enters `images.example.com` as the custom image URL and leaves the field
- **THEN** `https://images.example.com/` is saved and shown

#### Scenario: Typing is not interrupted
- **WHEN** the user is still typing in a URL field
- **THEN** the visible text and the cursor are not changed by the system

### Requirement: URL format
The system SHALL accept only absolute `http` or `https` URLs with a host and an optional port and path. It SHALL reject URLs that contain a user name, password, query or fragment.

#### Scenario: Credentials in a URL
- **WHEN** the user enters `https://user:secret@storage.example.com`
- **THEN** the value is rejected
- **AND** the message does not repeat the entered text

#### Scenario: Endpoint with a path
- **WHEN** the user enters `https://storage.example.com/v1/s3`
- **THEN** the value is accepted

#### Scenario: Unencrypted endpoint
- **WHEN** the user enters `http://localhost:9000`
- **THEN** the value is accepted with a warning that uploads to it are not encrypted

### Requirement: Error timing
The system SHALL NOT show field errors when the settings tab opens. It SHALL check a field when it loses focus, when Enter is pressed and when a connection test is requested, and SHALL remove an error as soon as the typed value becomes acceptable.

#### Scenario: New installation
- **WHEN** a new user opens settings for the first time
- **THEN** no error is shown

#### Scenario: Correcting a value
- **WHEN** a field shows an error and the user types an acceptable value
- **THEN** the error disappears without the user leaving the field
- **AND** the value is saved only when the edit ends

### Requirement: Errors are tied to their field
Each error or warning SHALL appear next to its field, SHALL say how to fix the problem, and SHALL be programmatically associated with the input. Errors SHALL also mark the input as invalid. Showing a message after an edit SHALL announce it to screen readers without moving focus.

#### Scenario: Screen reader on an invalid field
- **WHEN** the user focuses a field with an error
- **THEN** the field is announced as invalid together with its error text

#### Scenario: Error after leaving a field
- **WHEN** the user leaves a field with a malformed value
- **THEN** the error is announced once and focus stays where the user moved it

### Requirement: Warnings do not block
The system SHALL show a warning, and SHALL save the value, when a setting is usable but probably not what the user intends.

#### Scenario: Half of a query string
- **WHEN** only one of query string key and query string value is set
- **THEN** a warning says that the query string is used only when both are set

#### Scenario: R2 without a public URL
- **WHEN** Cloudflare R2 is selected and no custom image URL is in use
- **THEN** a warning in Links says that the R2 endpoint does not serve public links and asks for a public bucket URL
