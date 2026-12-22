// Copyright (c) 2026 the Perseva authors.
package com.perseva.mobile;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class DownloadsTest {

    @Test
    public void keepsAnOrdinaryNameAsItIs() {
        assertEquals("Q3 report.pdf", Downloads.safeName("Q3 report.pdf", null));
        assertEquals("résumé 2026.docx", Downloads.safeName("  résumé 2026.docx ", null));
    }

    @Test
    public void takesOnlyTheNameOfAPathAndNothingHidden() {
        assertEquals("passwd", Downloads.safeName("../../etc/passwd", null));
        assertEquals("notes.txt", Downloads.safeName("C:\\Users\\me\\notes.txt", null));
        assertEquals("bashrc", Downloads.safeName("..bashrc", null));
        assertEquals("a b c.txt", Downloads.safeName("a:b*c.txt", null));
        assertEquals("line one two.md", Downloads.safeName("line one\n\ttwo.md", null));
    }

    @Test
    public void namesAFileThatCameWithoutAName() {
        assertEquals("download", Downloads.safeName(null, null));
        assertEquals("download", Downloads.safeName("  ...  ", null));
        assertEquals("download", Downloads.safeName("/", null));
    }

    @Test
    public void cutsAVeryLongNameAndKeepsItsEnding() {
        String cut = Downloads.safeName("x".repeat(300) + ".csv", null);
        assertEquals(120, cut.length());
        assertTrue(cut.endsWith(".csv"));
    }

    @Test
    public void aFileThatFitsTheBridgeIsFetchedByThePage() {
        assertTrue(Downloads.viaPage(1));
        assertTrue(Downloads.viaPage(Downloads.MAX_PAGE_BYTES));
        assertFalse(Downloads.viaPage(Downloads.MAX_PAGE_BYTES + 1L));
        // No stated size: the page could be asked for more than the bridge takes, so the downloader has it.
        assertFalse(Downloads.viaPage(-1));
        assertFalse(Downloads.viaPage(0));
    }
}
