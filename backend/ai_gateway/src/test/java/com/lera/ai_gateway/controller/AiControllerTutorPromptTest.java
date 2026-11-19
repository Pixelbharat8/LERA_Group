package com.lera.ai_gateway.controller;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * The tutor page sends {@code subject: null} until a subject is picked, and the prompt was built
 * by string concatenation — so the model was told "You are an expert null tutor". The page's
 * language was dropped as well.
 */
class AiControllerTutorPromptTest {

    @Test
    void noSubject_isAGeneralTutor_neverTheWordNull() {
        String prompt = AiController.tutorPrompt(null, "EN");
        assertFalse(prompt.toLowerCase().contains("null"), prompt);
        assertTrue(prompt.startsWith("You are an expert tutor"), prompt);
    }

    @Test
    void blankOrLiteralNullSubject_isAGeneralTutorToo() {
        assertTrue(AiController.tutorPrompt("  ", null).startsWith("You are an expert tutor"));
        assertTrue(AiController.tutorPrompt("null", null).startsWith("You are an expert tutor"));
    }

    @Test
    void aSubject_isNamed() {
        assertTrue(AiController.tutorPrompt("Mathematics", null).contains("expert Mathematics tutor"));
    }

    @Test
    void theLanguage_isPassedThrough() {
        assertTrue(AiController.tutorPrompt("English", "VI").endsWith("Reply in Vietnamese."));
        assertTrue(AiController.tutorPrompt("English", "EN").endsWith("Reply in English."));
        // an unknown language adds no instruction rather than a guessed one
        assertFalse(AiController.tutorPrompt("English", "xx").contains("Reply in"));
    }
}
