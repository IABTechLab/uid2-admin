package com.uid2.admin.vertx;

import com.uid2.admin.auth.OktaAuthProvider;
import com.uid2.admin.vertx.service.EnclaveIdService;
import com.uid2.admin.vertx.service.IService;
import com.uid2.admin.vertx.test.ServiceTestBase;
import io.vertx.core.Vertx;
import io.vertx.junit5.VertxTestContext;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

public class LocalSessionCookieTest extends ServiceTestBase {
    public LocalSessionCookieTest() {
        config.put(OktaAuthProvider.OKTA_CALLBACK, "http://localhost:8089/oauth2-callback");
    }

    @Override
    protected IService createService() {
        return new EnclaveIdService(auth, writeLock, enclaveStoreWriter, enclaveIdentifierProvider, clock);
    }

    @Test
    public void sessionCookie_IsNotSecureOverPlainHttp(Vertx vertx, VertxTestContext testContext) {
        get(vertx, testContext, Endpoints.OPS_HEALTHCHECK, response -> {
            String cookie = response.getHeader("Set-Cookie");
            assertAll(
                    () -> assertFalse(cookie.contains("Secure"), cookie),
                    () -> assertTrue(cookie.contains("SameSite=Lax"), cookie));
            testContext.completeNow();
        });
    }
}
