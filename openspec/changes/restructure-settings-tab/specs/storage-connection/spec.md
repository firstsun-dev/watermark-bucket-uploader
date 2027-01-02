# Spec Delta

## Purpose

Defines how users choose a storage provider, get safe default values, and verify the connection, and when uploads may use it, without overwriting their configuration or exposing credentials.

## ADDED Requirements

### Requirement: Provider choice
The Storage section SHALL offer Cloudflare R2, AWS S3, MinIO, Backblaze B2 and Other S3-compatible. Selecting one SHALL apply its defaults and adjust hints and validation. Uploads SHALL follow the saved connection settings, never the provider name.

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
After the user selects a provider other than AWS S3, or turns on the custom endpoint, uploads SHALL be refused while the custom endpoint is on and blank. They SHALL NOT be sent to the default AWS endpoint. This applies whether the custom endpoint was on before the selection or not.

#### Scenario: Upload before the endpoint is entered
- **WHEN** a new user selects MinIO, fills everything except the endpoint, and pastes an image
- **THEN** the upload is refused and no request is sent

#### Scenario: Custom endpoint already on and empty
- **WHEN** an existing setup that reaches AWS through an empty custom endpoint has uploaded an image, and the user then selects MinIO and uploads another
- **THEN** the second upload is refused and no further request is sent

#### Scenario: Going back to AWS
- **WHEN** the user then selects AWS S3
- **THEN** the custom endpoint is turned off and uploads go to AWS S3 again

#### Scenario: Custom endpoint turned on by hand
- **WHEN** the user turns on the custom endpoint without entering one, and uploads an image
- **THEN** the upload is refused and no request is sent

### Requirement: Existing empty endpoint keeps working
A setup saved by an earlier version with the custom endpoint on and an empty endpoint SHALL keep sending requests to the AWS host it uses today, until the user selects a provider other than AWS S3 or turns the custom endpoint on again. The Storage section SHALL name that host and say which actions will block uploads.

#### Scenario: Only viewing settings
- **WHEN** the user of such a setup opens settings, moves through the fields and closes settings
- **THEN** nothing is saved and the saved data is identical
- **AND** the next upload goes to the same AWS host as before

#### Scenario: Hint for the compatible state
- **WHEN** the user of such a setup opens settings
- **THEN** a hint names the AWS host that requests go to, and does not say that uploads fail

#### Scenario: Testing the compatible state
- **WHEN** the user of such a setup runs the connection test
- **THEN** the endpoint field shows no error and the test request goes to the same AWS host as uploads

#### Scenario: Turning the custom endpoint off and on
- **WHEN** the user of such a setup turns the custom endpoint off and on again without entering an endpoint
- **THEN** the hint says that uploads are blocked, the connection test reports the endpoint as required
- **AND** uploads are refused and no request is sent

### Requirement: Uploads use only the current connection settings
When a connection setting is saved, the previous connection SHALL no longer be available to uploads by the time the save action returns, without waiting for the data file. Uploads that have not been sent SHALL use the new settings together. An upload already sent MAY finish with the old ones.

#### Scenario: Setup becomes unusable
- **WHEN** an upload has succeeded, and the user then clears the region, clears a key, or leaves the custom endpoint on and blank
- **THEN** every later upload in the same session is refused and no further request is sent

#### Scenario: Setup becomes usable again
- **WHEN** the user then restores valid settings
- **THEN** the next upload is sent to the restored destination without restarting the plugin

#### Scenario: Data file is slow or cannot be written
- **WHEN** the user clears the region and the data file has not been written yet, or writing fails
- **THEN** uploads are already refused

#### Scenario: Change during image processing
- **WHEN** the user saves a different endpoint and bucket while an image is being converted for upload
- **THEN** the image is sent to the new endpoint and bucket, and its link matches them

### Requirement: Uploads without a usable connection are refused
Uploads to the bucket SHALL be refused before sending when region, bucket, access key or secret key is blank, or when a custom endpoint is in use and blank. The existing empty endpoint described above is the only exception. The system SHALL show which settings are missing and where to enter them, without showing any value.

#### Scenario: Missing region and secret key
- **WHEN** region and secret key are blank and the user pastes an image
- **THEN** a message names both settings and where to enter them
- **AND** no request is sent, nothing is inserted into the note, and no success message appears

#### Scenario: Incomplete setup at startup
- **WHEN** the plugin starts with a blank access key and the user pastes an image
- **THEN** the upload is refused and the saved data is unchanged

#### Scenario: Copying to a local folder
- **WHEN** no connection setting is filled and copying to a local folder is on, globally or in the note's frontmatter
- **THEN** the image is copied as before

#### Scenario: Frontmatter turns local copying off
- **WHEN** no connection setting is filled, local copying is on globally, and the note's frontmatter turns it off
- **THEN** the upload is refused

#### Scenario: Refused auto-upload keeps the original
- **WHEN** an image is added to the vault and its auto-upload is refused
- **THEN** the original file is still in its place and not in the trash
- **AND** its link in the note is unchanged

### Requirement: Destination mismatch is visible
When the saved endpoint does not match the selected provider, the Storage section SHALL show a hint that names the host requests go to. The hint SHALL follow the provider table in the design and SHALL NOT block saving, testing or uploading. An unrecognized host SHALL NOT be described as an error.

#### Scenario: R2 endpoint kept after selecting B2
- **WHEN** a complete setup uses a Cloudflare R2 endpoint and the user selects Backblaze B2
- **THEN** the endpoint is kept
- **AND** a hint names the R2 host and says that it belongs to Cloudflare R2

#### Scenario: B2 endpoint kept after selecting R2
- **WHEN** a complete setup uses a Backblaze B2 endpoint and the user selects Cloudflare R2
- **THEN** a hint names the B2 host and says that it belongs to Backblaze B2

#### Scenario: Custom domain
- **WHEN** Cloudflare R2 is selected and the endpoint is `https://storage.example.com/`
- **THEN** a hint names `storage.example.com` and says that it can be ignored for an own domain or proxy
- **AND** the connection test and uploads remain available

#### Scenario: Provider without a known address
- **WHEN** MinIO is selected and the endpoint is `https://storage.example.com/`
- **THEN** no mismatch hint is shown

### Requirement: Test checks required fields first
The connection test SHALL first save acceptable pending edits, then check access key, secret key, region, bucket and, when a custom endpoint is in use, the endpoint. If any has an error, it SHALL show every error, move focus to the first, and send no request.

#### Scenario: Missing bucket and secret key
- **WHEN** the user runs the test with bucket and secret key blank
- **THEN** both fields show an error, the first in visual order has focus, and its error is announced
- **AND** no network request is sent and the previous connection state is kept

#### Scenario: Testing with an unfinished edit
- **WHEN** the user types a new acceptable bucket name and runs the test
- **THEN** the new name is saved and tested

### Requirement: Connection result stays visible
The Storage section SHALL always show one of these states as text: not tested, testing, successful, failed, needs retest. A finished result SHALL include the time, the bucket and the destination host, and SHALL stay until saved connection settings change, a new test starts, or the plugin is unloaded.

#### Scenario: Result after reopening settings
- **WHEN** a test succeeds and the user closes and reopens settings without changing them
- **THEN** the successful result is still shown with its time

#### Scenario: Restarting Obsidian
- **WHEN** a test has succeeded and Obsidian restarts
- **THEN** the state is not tested

#### Scenario: Destination host
- **WHEN** a test finishes for an endpoint with a port and a path, with path-style on or off
- **THEN** the result shows the endpoint's host and port without the bucket prefix, path, query or user information
- **AND** the request was sent to that host, with at most the bucket name in front of it

#### Scenario: What success means
- **WHEN** a test succeeds
- **THEN** the message says that the bucket was reached
- **AND** it does not claim that uploads or public links were verified

### Requirement: Changed settings require a retest
The state SHALL be needs retest whenever the last finished test used a different access key, secret key, region, bucket, effective endpoint or path-style option than the saved one. Text being typed and other settings SHALL NOT affect the state.

#### Scenario: Editing a credential after success
- **WHEN** the last test succeeded and the user types a different secret key
- **THEN** the state stays successful while typing
- **AND** it becomes needs retest when the edit is saved

#### Scenario: Editing during a test
- **WHEN** the user saves a different bucket while a test is running
- **THEN** the state is needs retest when the test finishes, whatever its result

#### Scenario: Unrelated setting
- **WHEN** the last test succeeded and the user saves a different bucket folder or the custom image URL
- **THEN** the state stays successful

#### Scenario: Restoring the tested value
- **WHEN** the user saves a different bucket after a successful test and then saves the tested name again
- **THEN** the earlier result is shown again with its original time

### Requirement: Test always finishes
Only one connection test SHALL run at a time, and a test SHALL end as failed if there is no response within 15 seconds. A response that arrives after its test has ended, or after the plugin is unloaded, SHALL be ignored.

#### Scenario: Unresponsive endpoint
- **WHEN** the endpoint does not respond for 15 seconds
- **THEN** the state becomes failed with a timeout message and the test can be run again

#### Scenario: Activating the test twice
- **WHEN** the user activates the test again while it is running
- **THEN** no second request is sent

#### Scenario: Late response
- **WHEN** a test times out, a second test finishes, and the response to the first then arrives
- **THEN** the result of the second test stays

#### Scenario: Response after unloading
- **WHEN** the plugin is unloaded during a test and the response arrives later
- **THEN** no result, message or log entry is produced

### Requirement: Accessible connection status
The system SHALL announce connection state changes to screen readers without moving focus, and SHALL expose that a test is in progress.

#### Scenario: Test starts
- **WHEN** a screen reader user starts a test
- **THEN** the testing state is announced and focus stays on the test control

#### Scenario: Test completes
- **WHEN** a test started by keyboard finishes
- **THEN** the new state is announced and focus stays on the test control

### Requirement: Credentials are never exposed
Messages and logs produced by settings validation and the connection test SHALL NOT contain the access key, secret key, signed headers, or raw error text from the server or the SDK, including in debug mode.

#### Scenario: Server error that repeats the access key
- **WHEN** a test fails with an error whose text contains the access key ID
- **THEN** the displayed message and the developer console contain a failure category and HTTP status, and not the key

#### Scenario: Saved data
- **WHEN** the saved configuration is compared between the moment pending edits have been saved and the moment the test has finished
- **THEN** both are identical, so no result and no copy or hash of a credential was added
