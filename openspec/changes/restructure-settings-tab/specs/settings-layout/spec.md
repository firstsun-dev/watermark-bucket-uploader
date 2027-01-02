# Spec Delta

## Purpose

Defines how plugin settings are grouped and presented, so that users can find them by purpose, keep their saved configuration, and operate them with any input method or screen width.

## ADDED Requirements

### Requirement: Settings are grouped by user purpose
The settings tab SHALL present exactly six top-level sections in this order: Storage, Links, Upload behavior, Image optimization, Watermark, Advanced. Every setting that was available before the regrouping SHALL remain available in exactly one section.

#### Scenario: Opening the settings tab
- **WHEN** the user opens the plugin settings
- **THEN** the six sections appear in the specified order
- **AND** Storage is expanded and the other five are collapsed

#### Scenario: Finding debug mode
- **WHEN** the user expands Advanced
- **THEN** the debug mode setting is there
- **AND** there is no separate Debug section

#### Scenario: No setting is lost
- **WHEN** the controls in the new layout are compared with the field mapping in the design
- **THEN** every setting that had a control before still has exactly one

### Requirement: Saved configuration is preserved
The plugin SHALL load configuration saved by earlier versions without losing or changing any value. Opening the settings tab, moving focus through it, and closing it SHALL NOT change saved configuration.

#### Scenario: Upgrading with an existing configuration
- **WHEN** a user with a complete saved configuration installs the new version
- **THEN** every saved value is unchanged
- **AND** uploads use the same endpoint, object key, link and image processing as before

#### Scenario: Looking without editing
- **WHEN** the user opens settings, tabs through every field and closes settings
- **THEN** the saved configuration is identical to what it was

#### Scenario: Returning to an earlier version
- **WHEN** the user reinstalls the previous version after using the new one
- **THEN** that version loads the configuration and uploads with the same settings

### Requirement: Watermark behavior is unchanged
Regrouping SHALL NOT change any watermark control, default, preview result or watermark output.

#### Scenario: Same watermark after the upgrade
- **WHEN** the same image is uploaded with the same watermark settings before and after the regrouping
- **THEN** the watermark has the same content, position, size and opacity

### Requirement: Keyboard operation
Every control in the settings tab SHALL be reachable and operable with the keyboard alone, SHALL show a visible focus indicator, and SHALL follow the visual order.

#### Scenario: Setting up storage by keyboard
- **WHEN** a user completes the Storage section and runs the connection test using only the keyboard
- **THEN** every step can be completed
- **AND** the focused control is always visibly indicated

#### Scenario: Revealing a credential by keyboard
- **WHEN** the user focuses the show or hide control of a credential field and presses Enter or Space
- **THEN** the credential switches between hidden and visible

### Requirement: Assistive technology support
Icon-only controls SHALL have an accessible name that describes their action. State SHALL be conveyed by text, not by color or icon alone.

#### Scenario: Credential visibility control
- **WHEN** a screen reader reaches the show or hide control of the secret key
- **THEN** it announces a button with a name that identifies the action and the field

#### Scenario: State without color
- **WHEN** an error, warning or connection result is displayed without color
- **THEN** its meaning is still clear from its text

### Requirement: Narrow screen layout
The settings tab SHALL be usable at a viewport width of 320 CSS pixels without horizontal scrolling, including with long endpoint, bucket and error text. On touch devices, buttons added or restyled by this change SHALL be at least 40 by 40 CSS pixels.

#### Scenario: Phone-width viewport
- **WHEN** the settings tab is shown at 320px with a 100-character endpoint and a connection result visible
- **THEN** nothing overflows horizontally and no control is cut off

### Requirement: Native theme
Settings styles SHALL take their colors from Obsidian CSS variables, and SHALL remain legible in the default light and dark themes.

#### Scenario: Switching theme
- **WHEN** the user switches between the default light and dark themes
- **THEN** section headers, errors, warnings, focus indicators and connection results follow the theme and stay legible
