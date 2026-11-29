package com.stride.challenges;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;

/**
 * Read-only provider for the one share image Zelo creates. Not exported: other apps can read the
 * file only through the temporary permission granted on the share intent.
 */
public final class ShareProvider extends ContentProvider {

  static final String FILE_NAME = "zelo-progress.png";

  static String authority(Context c) {
    return c.getPackageName() + ".share";
  }

  static File file(Context c) {
    return new File(new File(c.getCacheDir(), "shared"), FILE_NAME);
  }

  /** Writes the PNG and opens Android's share sheet with the image and caption. */
  static void share(android.app.Activity a, byte[] png, String text) throws java.io.IOException {
    File f = file(a);
    File dir = f.getParentFile();
    if (dir != null && !dir.isDirectory() && !dir.mkdirs()) throw new java.io.IOException(
      "No space"
    );
    try (FileOutputStream out = new FileOutputStream(f)) {
      out.write(png);
    }
    Uri uri = new Uri.Builder()
      .scheme("content")
      .authority(authority(a))
      .appendPath(FILE_NAME)
      .appendQueryParameter("v", String.valueOf(System.currentTimeMillis()))
      .build();
    Intent send = new Intent(Intent.ACTION_SEND)
      .setType("image/png")
      .putExtra(Intent.EXTRA_STREAM, uri)
      .putExtra(Intent.EXTRA_TEXT, text)
      .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
    send.setClipData(android.content.ClipData.newRawUri("Zelo progress", uri));
    a.startActivity(
      Intent.createChooser(send, "Share your progress").addFlags(
        Intent.FLAG_GRANT_READ_URI_PERMISSION
      )
    );
  }

  private boolean ours(Uri uri) {
    return (
      getContext() != null &&
      authority(getContext()).equals(uri.getAuthority()) &&
      uri.getPathSegments().size() == 1 &&
      FILE_NAME.equals(uri.getLastPathSegment())
    );
  }

  @Override
  public boolean onCreate() {
    return true;
  }

  @Override
  public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
    if (!ours(uri) || !"r".equals(mode)) throw new FileNotFoundException();
    return ParcelFileDescriptor.open(file(getContext()), ParcelFileDescriptor.MODE_READ_ONLY);
  }

  @Override
  public String getType(Uri uri) {
    return ours(uri) ? "image/png" : null;
  }

  @Override
  public Cursor query(Uri uri, String[] projection, String sel, String[] args, String sort) {
    if (!ours(uri)) return null;
    String[] cols =
      projection != null
        ? projection
        : new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE };
    MatrixCursor cursor = new MatrixCursor(cols, 1);
    Object[] row = new Object[cols.length];
    for (int i = 0; i < cols.length; i++) {
      if (OpenableColumns.DISPLAY_NAME.equals(cols[i])) row[i] = FILE_NAME;
      else if (OpenableColumns.SIZE.equals(cols[i])) row[i] = file(getContext()).length();
    }
    cursor.addRow(row);
    return cursor;
  }

  @Override
  public Uri insert(Uri uri, ContentValues values) {
    return null;
  }

  @Override
  public int delete(Uri uri, String sel, String[] args) {
    return 0;
  }

  @Override
  public int update(Uri uri, ContentValues values, String sel, String[] args) {
    return 0;
  }
}
