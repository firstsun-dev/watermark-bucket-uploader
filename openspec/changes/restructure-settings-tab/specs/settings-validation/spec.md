# Spec Delta

## Purpose

Defines which setting values are accepted, when and where problems are reported, and how rejected input is kept from breaking a working configuration.

## ADDED Requirements

### Requirement: Malformed values are not saved
When the user enters a value that breaks a field's format rule, the system SHALL keep the last saved value in use and SHALL say at the field that the input was not saved. A text field SHALL always be clearable, including credentials.

#### Scenario: Malformed endpoint
- **WHEN** the saved endpoint is valid and the user types a malformed URL and leaves the field
- **THEN** the field shows an error that says the value was not saved
- **AND** uploads continue to use the saved endpoint

#### Scenario: Removing a credential
- **WHEN** the user clears the secret key
- **THEN** the empty value is saved and the old secret is no longer stored
- **AND** leaving the field shows that a secret key is required

#### Scenario: Non-positive image limit
- **WHEN** the user enters `0`, `-5` or `12abc` as the maximum width or height
- **THEN** the field shows an error and the saved limit does not change

### Requirement: URL normalization
For the endpoint URL and the custom image URL, the system SHALL trim whitespace, add `https://` when no scheme is given, and end the saved URL with `/`. The visible text SHALL only be rewritten when the field loses focus after an edit.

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
The system SHALL NOT show field errors when the settings tab opens. It SHALL check a field when it loses focus and when a connection test is requested, and SHALL remove an error as soon as the value becomes acceptable.

#### Scenario: New installation
- **WHEN** a new user opens settings for the first time
- **THEN** no error is shown

#### Scenario: Correcting a value
- **WHEN** a field shows an error and the user types an acceptable value
- **THEN** the error disappears without the user leaving the field

### Requirement: Errors are tied to their field
Each error or warning SHALL appear next to its field, SHALL say how to fix the problem, and SHALL be programmatically associated with the input. Errors SHALL also mark the input as invalid. Messages SHALL be announced by screen readers without moving focus.

#### Scenario: Screen reader on an invalid field
- **WHEN** the user focuses a field with an error
- **THEN** the field is announced as invalid together with its error text

### Requirement: Warnings do not block
The system SHALL show a warning, and SHALL save the value, when a setting is usable but probably not what the user intends.

#### Scenario: Half of a query string
- **WHEN** only one of query string key and query string value is set
- **THEN** a warning says that the query string is used only when both are set

#### Scenario: R2 without a public URL
- **WHEN** Cloudflare R2 is selected and no custom image URL is in use
- **THEN** a warning in Links says that the R2 endpoint does not serve public links and asks for a public bucket URL
