using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;

internal static class IconGen
{
    private static readonly int[] Sizes = { 16, 24, 32, 48, 64, 128, 256 };

    public static int Main(string[] args)
    {
        string output = args.Length > 0 ? args[0] : "sam.ico";
        var frames = new List<byte[]>();
        foreach (int size in Sizes)
        {
            using (Bitmap bmp = Render(size))
            {
                frames.Add(ToDib(bmp));
            }
        }
        using (var fs = new FileStream(output, FileMode.Create, FileAccess.Write))
        using (var w = new BinaryWriter(fs))
        {
            w.Write((ushort)0);
            w.Write((ushort)1);
            w.Write((ushort)Sizes.Length);
            int offset = 6 + 16 * Sizes.Length;
            for (int i = 0; i < Sizes.Length; i++)
            {
                int s = Sizes[i];
                w.Write((byte)(s >= 256 ? 0 : s));
                w.Write((byte)(s >= 256 ? 0 : s));
                w.Write((byte)0);
                w.Write((byte)0);
                w.Write((ushort)1);
                w.Write((ushort)32);
                w.Write((uint)frames[i].Length);
                w.Write((uint)offset);
                offset += frames[i].Length;
            }
            foreach (byte[] frame in frames) w.Write(frame);
        }
        Console.WriteLine("icon written: " + output);
        return 0;
    }

    private static byte[] ToDib(Bitmap bmp)
    {
        int w = bmp.Width, h = bmp.Height;
        using (var ms = new MemoryStream())
        using (var bw = new BinaryWriter(ms))
        {
            bw.Write((uint)40);
            bw.Write((int)w);
            bw.Write((int)(h * 2));
            bw.Write((ushort)1);
            bw.Write((ushort)32);
            bw.Write((uint)0);
            bw.Write((uint)(w * h * 4));
            bw.Write((int)0);
            bw.Write((int)0);
            bw.Write((uint)0);
            bw.Write((uint)0);

            for (int y = h - 1; y >= 0; y--)
            {
                for (int x = 0; x < w; x++)
                {
                    Color c = bmp.GetPixel(x, y);
                    bw.Write(c.B);
                    bw.Write(c.G);
                    bw.Write(c.R);
                    bw.Write(c.A);
                }
            }

            int rowBytes = ((w + 31) / 32) * 4;
            for (int y = h - 1; y >= 0; y--)
            {
                var row = new byte[rowBytes];
                for (int x = 0; x < w; x++)
                {
                    if (bmp.GetPixel(x, y).A == 0)
                    {
                        row[x >> 3] |= (byte)(0x80 >> (x & 7));
                    }
                }
                bw.Write(row);
            }
            bw.Flush();
            return ms.ToArray();
        }
    }

    private static Bitmap Render(int size)
    {
        int scale = 4;
        int big = size * scale;
        using (var canvas = new Bitmap(big, big, PixelFormat.Format32bppArgb))
        {
            using (Graphics g = Graphics.FromImage(canvas))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                g.Clear(Color.Transparent);

                float unit = big / 24f;
                float pad = unit * 1.5f;
                var box = new RectangleF(pad, pad, big - pad * 2, big - pad * 2);
                float radius = unit * 5.75f;
                using (GraphicsPath round = RoundedRect(box, radius))
                using (var brush = new SolidBrush(Color.FromArgb(255, 77, 141, 255)))
                {
                    g.FillPath(brush, round);
                }

                DrawBrandMark(g, unit);
            }

            var small = new Bitmap(size, size, PixelFormat.Format32bppArgb);
            using (Graphics sg = Graphics.FromImage(small))
            {
                sg.SmoothingMode = SmoothingMode.AntiAlias;
                sg.InterpolationMode = InterpolationMode.HighQualityBicubic;
                sg.PixelOffsetMode = PixelOffsetMode.HighQuality;
                sg.CompositingQuality = CompositingQuality.HighQuality;
                sg.DrawImage(canvas, new Rectangle(0, 0, size, size));
            }
            return small;
        }
    }

    private static void DrawBrandMark(Graphics g, float unit)
    {
        Color ink = Color.FromArgb(255, 237, 237, 240);

        using (var white = new SolidBrush(ink))
        {
            using (var cup = new GraphicsPath())
            {
                cup.AddLine(Point(unit, 7f, 5.1f), Point(unit, 17f, 5.1f));
                cup.AddLine(Point(unit, 17f, 5.1f), Point(unit, 17f, 9.6f));
                cup.AddBezier(
                    Point(unit, 17f, 9.6f),
                    Point(unit, 17f, 12.15f),
                    Point(unit, 15.55f, 14.2f),
                    Point(unit, 13.15f, 15.05f));
                cup.AddLine(Point(unit, 13.15f, 15.05f), Point(unit, 13.15f, 17.1f));
                cup.AddLine(Point(unit, 13.15f, 17.1f), Point(unit, 15.9f, 17.1f));
                cup.AddLine(Point(unit, 15.9f, 17.1f), Point(unit, 15.9f, 19.3f));
                cup.AddLine(Point(unit, 15.9f, 19.3f), Point(unit, 8.1f, 19.3f));
                cup.AddLine(Point(unit, 8.1f, 19.3f), Point(unit, 8.1f, 17.1f));
                cup.AddLine(Point(unit, 8.1f, 17.1f), Point(unit, 10.85f, 17.1f));
                cup.AddLine(Point(unit, 10.85f, 17.1f), Point(unit, 10.85f, 15.05f));
                cup.AddBezier(
                    Point(unit, 10.85f, 15.05f),
                    Point(unit, 8.45f, 14.2f),
                    Point(unit, 7f, 12.15f),
                    Point(unit, 7f, 9.6f));
                cup.CloseFigure();
                g.FillPath(white, cup);
            }
        }

        using (var handlePen = new Pen(ink, unit * 1.8f))
        {
            handlePen.StartCap = LineCap.Round;
            handlePen.EndCap = LineCap.Round;
            handlePen.LineJoin = LineJoin.Round;

            using (var left = new GraphicsPath())
            {
                left.AddLine(Point(unit, 7f, 6.8f), Point(unit, 4.5f, 6.8f));
                left.AddBezier(
                    Point(unit, 4.5f, 6.8f),
                    Point(unit, 4.5f, 9.35f),
                    Point(unit, 5.55f, 11.05f),
                    Point(unit, 7.5f, 11.8f));
                g.DrawPath(handlePen, left);
            }

            using (var right = new GraphicsPath())
            {
                right.AddLine(Point(unit, 17f, 6.8f), Point(unit, 19.5f, 6.8f));
                right.AddBezier(
                    Point(unit, 19.5f, 6.8f),
                    Point(unit, 19.5f, 9.35f),
                    Point(unit, 18.45f, 11.05f),
                    Point(unit, 16.5f, 11.8f));
                g.DrawPath(handlePen, right);
            }
        }
    }

    private static PointF Point(float unit, float x, float y)
    {
        return new PointF(unit * x, unit * y);
    }

    private static GraphicsPath RoundedRect(RectangleF r, float radius)
    {
        var path = new GraphicsPath();
        float d = radius * 2;
        path.AddArc(r.X, r.Y, d, d, 180, 90);
        path.AddArc(r.Right - d, r.Y, d, d, 270, 90);
        path.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        path.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
        path.CloseFigure();
        return path;
    }
}
