# Spec Delta

## Purpose

Defines how users choose a storage provider, get safe default values, and verify the connection, without overwriting their configuration or exposing credentials.

## ADDED Requirements

### Requirement: Provider choice
The Storage section SHALL offer Cloudflare R2, AWS S3, MinIO, Backblaze B2 and Other S3-compatible. The choice SHALL only affect defaults, hints and validation. It SHALL NOT itself change where uploads are sent.

#### Scenario: Existing R2 configuration
- **WHEN** a user whose saved endpoint is on `r2.cloudflarestorage.com` opens settings after upgrading
- **THEN** Cloudflare R2 is shown as the provider
- **AND** nothing is saved until the user changes a setting

#### Scenario: New installation
- **WHEN** no connection setting has a value
- **THEN** the provider shows a prompt to choose one instead of a preselected provider

### Requirement: Presets never overwrite user values
Selecting a provider SHALL only fill a blank region and switch connection options as defined in the design. It SHALL NOT change a non-blank region, endpoint, bucket, credential, folder or public URL.

#### Scenario: Region already set
- **WHEN** the region is `eu-central-1` and the user selects Cloudflare R2
- **THEN** the region stays `eu-central-1`

#### Scenario: Blank region
- **WHEN** the region is blank and the user selects Cloudflare R2
- **THEN** the region becomes `auto`

#### Scenario: Value with no safe default
- **WHEN** the region is blank and the user selects AWS S3 or Backblaze B2
- **THEN** the region stays blank and the field shows an example

### Requirement: Selecting a provider keeps a complete setup working
When access key, secret key, region, bucket and, if a custom endpoint is in use, the endpoint are all filled, selecting a provider SHALL change only the recorded provider. Anything the new provider needs SHALL be shown as a hint.

#### Scenario: Accidental selection
- **WHEN** a user with a complete AWS S3 setup selects Cloudflare R2
- **THEN** uploads continue to go to AWS S3
- **AND** a hint says that Cloudflare R2 needs a custom endpoint

#### Scenario: Correcting a first choice
- **WHEN** a new user selects MinIO, enters no endpoint, and then selects AWS S3
- **THEN** the custom endpoint is turned off again

#### Scenario: AWS selected with a custom endpoint
- **WHEN** a custom endpoint is in use and the user selects AWS S3
- **THEN** the endpoint stays in use
- **AND** a hint says that requests go to that endpoint and how to turn it off

### Requirement: No fallback to another provider
When a preset turns on the custom endpoint and no endpoint has been entered, uploads SHALL fail instead of being sent to the default AWS endpoint.

#### Scenario: Upload before the endpoint is entered
- **WHEN** a new user selects MinIO, fills everything except the endpoint, and pastes an image
- **THEN** no request is sent to any AWS host

### Requirement: Test checks required fields first
The connection test SHALL check access key, secret key, region, bucket and, when a custom endpoint is in use, the endpoint. If any has an error, it SHALL show every error, move focus to the first, and send no request.

#### Scenario: Missing bucket and secret key
- **WHEN** the user runs the test with bucket and secret key blank
- **THEN** both fields show an error and the first in visual order has focus
- **AND** no network request is sent and the previous connection state is kept

### Requirement: Connection result stays visible
The Storage section SHALL always show one of these states as text: not tested, testing, successful, failed, needs retest. A finished result SHALL include the time of the test and the bucket, and SHALL stay until settings change, a new test starts, or the plugin is unloaded.

#### Scenario: Result after reopening settings
- **WHEN** a test succeeds and the user closes and reopens settings without changing them
- **THEN** the successful result is still shown with its time

#### Scenario: Restarting Obsidian
- **WHEN** a test has succeeded and Obsidian restarts
- **THEN** the state is not tested

#### Scenario: What success means
- **WHEN** a test succeeds
- **THEN** the message says that the bucket was reached
- **AND** it does not claim that uploads or public links were verified

### Requirement: Changed settings require a retest
The state SHALL be needs retest whenever the last finished test used a different access key, secret key, region, bucket, effective endpoint or path-style option than the current one. Other settings SHALL NOT affect the state.

#### Scenario: Editing a credential after success
- **WHEN** the last test succeeded and the user changes the secret key
- **THEN** the state becomes needs retest

#### Scenario: Editing during a test
- **WHEN** the user changes the bucket while a test is running
- **THEN** the state is needs retest when the test finishes, whatever its result

#### Scenario: Unrelated setting
- **WHEN** the last test succeeded and the user changes the bucket folder or the custom image URL
- **THEN** the state stays successful

#### Scenario: Restoring the tested value
- **WHEN** the user changes the bucket after a successful test and then restores the tested name
- **THEN** the earlier result is shown again with its original time

### Requirement: Test always finishes
Only one connection test SHALL run at a time, and a test SHALL end as failed if there is no response within 15 seconds.

#### Scenario: Unresponsive endpoint
- **WHEN** the endpoint does not respond for 15 seconds
- **THEN** the state becomes failed with a timeout message and the test can be run again

### Requirement: Accessible connection status
The system SHALL announce connection state changes to screen readers without moving focus, and SHALL expose that a test is in progress.

#### Scenario: Test completes
- **WHEN** a test started by keyboard finishes
- **THEN** the new state is announced and focus stays on the test control

### Requirement: Credentials are never exposed
Messages and logs produced by settings validation and the connection test SHALL NOT contain the access key, secret key, signed headers, or raw error text from the server or the SDK, including in debug mode.

#### Scenario: Server error that repeats the access key
- **WHEN** a test fails with an error whose text contains the access key ID
- **THEN** the displayed message and the developer console contain a failure category and HTTP status, and not the key

#### Scenario: Saved data
- **WHEN** a test finishes
- **THEN** neither its result nor a copy or hash of the tested credentials is added to the saved configuration
