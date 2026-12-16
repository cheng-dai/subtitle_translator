// The page people see after paying. Supabase turns HTML from its own domain
// into plain text, so this is text. Lingon 2.0 and later read the key from
// this page and unlock themselves (2.0.1 then opens its own thank-you page);
// 1.8 needs the key pasted in by hand, so the instructions stay.
export function unlockedPage(licenseKey: string): string {
  return `THANK YOU! LINGON IS UNLOCKING

Lingon unlocks itself in this browser within a few seconds.

Save your license key first. You need it if you reinstall Lingon or use it
in another browser:

${licenseKey}

Didn't unlock, or using an older version of Lingon? Open the Lingon popup,
choose "Already purchased?" and paste the key above.

Once you've saved the key, you can close this tab and go back to your video.`;
}
