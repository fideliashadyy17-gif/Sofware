// Outil d'essai (Windows) : échelle de l'écran, position exacte des fenêtres, vraie souris. Jamais inclus dans l'installateur.
using System; using System.Diagnostics; using System.Runtime.InteropServices; using System.Text; using System.Threading;
static class P {
  [StructLayout(LayoutKind.Sequential)] struct R { public int l, t, r, b; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct DM { [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string n; public short sv, dv, size, extra; public int fields, px, py, orient, fix; public short color, duplex, yres, tt, coll; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string form; public short log; public int bits, w, h, flags, freq, a, b, c, d, e, f, g, i; }
  struct PT { public int x, y; }
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(PT p);
  [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  delegate bool E(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("user32.dll")] static extern bool EnumWindows(E f, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern void mouse_event(uint f, int x, int y, uint d, UIntPtr e);
  [DllImport("user32.dll")] static extern bool SystemParametersInfo(uint a, uint b, ref R r, uint c);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool EnumDisplaySettings(string n, int i, ref DM d);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int ChangeDisplaySettings(ref DM d, int f);
  [DllImport("user32.dll")] static extern int GetDisplayConfigBufferSizes(uint f, out uint p, out uint m);
  [DllImport("user32.dll")] static extern int QueryDisplayConfig(uint f, ref uint p, byte[] pa, ref uint m, byte[] ma, IntPtr t);
  [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(byte[] b);
  [DllImport("user32.dll")] static extern int DisplayConfigSetDeviceInfo(byte[] b);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  static string Title(IntPtr h) { StringBuilder s = new StringBuilder(80); GetWindowText(h, s, 80); return s.ToString(); }
  static int I(string s) { return int.Parse(s); }
  static void Put(byte[] b, int at, int v) { Array.Copy(BitConverter.GetBytes(v), 0, b, at, 4); }
  static int Main(string[] a) {
    SetProcessDpiAwarenessContext(new IntPtr(-4));
    if (a[0] == "ecran") { DM d = new DM(); d.size = (short)Marshal.SizeOf(typeof(DM)); EnumDisplaySettings(null, -1, ref d); d.w = I(a[1]); d.h = I(a[2]); d.fields = 0x180000; int r = ChangeDisplaySettings(ref d, 0); EnumDisplaySettings(null, -1, ref d); Console.WriteLine(r + " " + d.w + "x" + d.h); return 0; }
    if (a[0] == "echelle") {
      uint p, m; GetDisplayConfigBufferSizes(2, out p, out m); byte[] pa = new byte[72 * p], ma = new byte[64 * m]; int q = QueryDisplayConfig(2, ref p, pa, ref m, ma, IntPtr.Zero); if (q != 0 || p == 0) { Console.WriteLine("echec lecture " + q); return 1; }
      byte[] g = new byte[32]; Put(g, 0, -3); Put(g, 4, 32); Array.Copy(pa, 0, g, 8, 12); int e = DisplayConfigGetDeviceInfo(g); if (e != 0) { Console.WriteLine("echec echelle " + e); return 1; }
      int min = BitConverter.ToInt32(g, 20), cur = BitConverter.ToInt32(g, 24), max = BitConverter.ToInt32(g, 28); int[] l = { 100, 125, 150, 175, 200, 225, 250, 300, 350, 400, 450, 500 }; int want = Array.IndexOf(l, I(a[1])) + min;
      byte[] s = new byte[24]; Put(s, 0, -4); Put(s, 4, 24); Array.Copy(pa, 0, s, 8, 12); Put(s, 20, want); int z = DisplayConfigSetDeviceInfo(s); Console.WriteLine("min " + min + " avant " + cur + " max " + max + " demande " + want + " resultat " + z); return z;
    }
    // Comme sur un ordinateur normal : la fenêtre suit la souris, pas seulement son contour.
    if (a[0] == "plein") { R r = new R(); SystemParametersInfo(0x25, 1, ref r, 3); return 0; }
    if (a[0] == "photo") { using (var b = new System.Drawing.Bitmap(1920, 1080)) { using (var g = System.Drawing.Graphics.FromImage(b)) g.CopyFromScreen(0, 0, 0, 0, b.Size); using (var c = new System.Drawing.Bitmap(b, 960, 540)) c.Save(a[1], System.Drawing.Imaging.ImageFormat.Jpeg); } return 0; }
    if (a[0] == "zone") { R r = new R(); SystemParametersInfo(0x30, 0, ref r, 0); Console.WriteLine(r.l + " " + r.t + " " + (r.r - r.l) + " " + (r.b - r.t)); return 0; }
    // Fenêtre toujours au-dessus appartenant au programme demandé, observée « n » fois.
    if (a[0] == "suivre") {
      for (int i = 0; i < I(a[2]); i++) { string o = "-"; EnumWindows(delegate(IntPtr h, IntPtr x) { uint pid; GetWindowThreadProcessId(h, out pid); if (!IsWindowVisible(h) || (GetWindowLong(h, -20) & 8) == 0) return true; try { if (Process.GetProcessById((int)pid).ProcessName != a[1]) return true; } catch { return true; } R r; GetWindowRect(h, out r); if (r.r - r.l < 200) return true; o = r.l + " " + r.t + " " + (r.r - r.l) + " " + (r.b - r.t) + " " + GetDpiForWindow(h); return false; }, IntPtr.Zero); Console.WriteLine(o); if (i + 1 < I(a[2])) Thread.Sleep(I(a[3])); } return 0;
    }
    if (a[0] == "glisser") { int x = I(a[1]), y = I(a[2]), u = I(a[3]), v = I(a[4]); /* une vraie souris arrive en glissant */ for (int i = 12; i >= 0; i--) { SetCursorPos(x - i * 5, y + i * 3); mouse_event(1, 0, 0, 0, UIntPtr.Zero); Thread.Sleep(20); } Thread.Sleep(250); { IntPtr h = WindowFromPoint(new PT { x = x, y = y }); uint pid; GetWindowThreadProcessId(h, out pid); Console.WriteLine(Process.GetProcessById((int)pid).ProcessName + " zone " + SendMessage(h, 0x84, IntPtr.Zero, new IntPtr((y << 16) | (x & 0xffff))) + " premier plan " + (GetForegroundWindow() == h) + " capture " + Title(GetForegroundWindow())); } mouse_event(2, 0, 0, 0, UIntPtr.Zero); Thread.Sleep(120); /* départ progressif : Windows ne commence un glissement que si le premier mouvement reste dans l'en-tête */ for (int i = 1; i <= 40; i++) { SetCursorPos(x + (u - x) * i * i / 1600, y + (v - y) * i * i / 1600); mouse_event(1, 0, 0, 0, UIntPtr.Zero); Thread.Sleep(16); } Thread.Sleep(120); mouse_event(4, 0, 0, 0, UIntPtr.Zero); Thread.Sleep(200); return 0; }
    return 2;
  }
}
