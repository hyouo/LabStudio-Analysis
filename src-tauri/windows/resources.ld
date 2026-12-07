/* Tauri supplies the application manifest. Keep the other MinGW startup resources. */
SECTIONS {
  /DISCARD/ : { *default-manifest.o(.rsrc) }
}
INSERT BEFORE .rsrc;
