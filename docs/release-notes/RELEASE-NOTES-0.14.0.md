# Docuherence 0.14.0

Docuherence now runs on Windows and Linux as well as the Mac. The Windows and Linux builds are offered as a courtesy. They are not code signed, so each system asks once before opening them, and the steps are below.

## Downloads

| Computer | File |
| --- | --- |
| Mac with an M series chip | `Docuherence-Mac-AppleSilicon.zip` |
| Mac with an Intel processor | `Docuherence-Mac-Intel.zip` |
| Windows 10 or 11, 64 bit | `Docuherence-Windows-x64.zip` |
| Linux, 64 bit x86 | `Docuherence-Linux-x64.tar.gz` |

The Mac builds are signed and notarized by Apple and open with a plain double click.

## Opening on Windows

1. Right click the zip and choose Extract All.
2. Open the extracted folder and double click `Docuherence.exe`.
3. Windows shows "Windows protected your PC." Choose More info, then Run anyway. This happens only the first time.

## Opening on Linux

Unpack the tarball, then give the sandbox helper the ownership it needs. Some distributions, Ubuntu 24.04 among them, will not start the application without this. It is needed once.

```sh
tar -xzf Docuherence-Linux-x64.tar.gz
cd Docuherence-linux-x64
sudo chown root chrome-sandbox
sudo chmod 4755 chrome-sandbox
./Docuherence
```

## Good to know

- Microsoft Word has no Linux version. On Linux, Docuherence works with LibreOffice, OnlyOffice, and WPS Office, and finds whichever is installed.
- Word on Windows locks a document while it is open. Work a collaborator sends while you have the file open in Word waits until you close it, then arrives. Nothing is lost in the meantime.
- Your documents and their history stay on your own computer, in `%APPDATA%\Docuherence` on Windows and `~/.config/Docuherence` on Linux.

## Also in this release

- Each person's color on copy buttons and initials now shows, and each document opens at its own page width and margins.
- Docuherence now turns down every request for the camera, microphone, location, or notifications without asking, since it needs none of them.
