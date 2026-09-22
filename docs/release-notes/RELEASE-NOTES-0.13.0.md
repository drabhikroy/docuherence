# Docuherence 0.13.0

This release gives Docuherence a proper menu and an in-app license, and closes several security gaps found in a full review of the code.

## Menu, About, and License

- Docuherence now has a menu bar of its own, with New Document, Add a Document, Receive a Document, Settings, Help, and the walkthrough, and the standard macOS Edit, View, and Window menus.
- About Docuherence shows the version and copyright.
- Latest Release, beneath About, opens the newest release in your web browser.
- Help now ends with a License section, and the full license can be read inside the app.

## Security

- The Docuherence window can only ever show Docuherence itself.
- The window's page now runs sandboxed, with no direct access to your files.
- Files arriving through a shared folder are checked for size before they are opened, and each version is checked against its fingerprint before it is kept.
- The library Docuherence uses to open shared files is upgraded to fix three published security advisories.
- Show in Finder only opens files Docuherence saved itself.
