package com.uid2.admin.vertx;

import com.uid2.admin.auth.OktaAuthProvider;
import com.uid2.admin.vertx.service.EnclaveIdService;
import com.uid2.admin.vertx.service.IService;
import com.uid2.admin.vertx.test.ServiceTestBase;
import com.uid2.shared.auth.Role;
import io.vertx.core.Vertx;
import io.vertx.core.buffer.Buffer;
import io.vertx.core.http.HttpMethod;
import io.vertx.ext.web.client.HttpRequest;
import io.vertx.ext.web.client.WebClient;
import io.vertx.junit5.VertxTestContext;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

public class SameOriginTest extends ServiceTestBase {
    private static final String ADD_ENCLAVE = "api/enclave/add?name=test&protocol=aws-nitro&enclave_id=123";

    public SameOriginTest() {
        config.put(OktaAuthProvider.OKTA_CALLBACK, "https://admin.example.com/oauth2-callback");
    }

    @Override
    protected IService createService() {
        return new EnclaveIdService(auth, writeLock, enclaveStoreWriter, enclaveIdentifierProvider, clock);
    }

    @ParameterizedTest(name = "Sec-Fetch-Site={0}, Origin={1} -> {2}")
    @CsvSource({
            "same-origin, https://admin.example.com,          200",
            "same-origin,,                                    200",
            ",            https://admin.example.com,          200",
            "cross-site,  https://third-party.example,           403",
            "same-site,   https://other.example.com,          403",
            "none,,                                           403",
            "cross-site,  https://admin.example.com,          403",
            ",            https://third-party.example,           403",
            ",            https://admin.example.com.third-party.example, 403",
            ",            http://admin.example.com,           403",
            ",            null,                               403",
            ",,                                               403",
    })
    public void sessionWrite_RequiresSameOrigin(String secFetchSite, String origin, int expectedStatus, Vertx vertx, VertxTestContext testContext) {
        fakeAuth(Role.PRIVILEGED);
        when(enclaveIdentifierProvider.getAll()).thenReturn(List.of());

        send(vertx, testContext, HttpMethod.POST, ADD_ENCLAVE, secFetchSite, origin, expectedStatus,
                () -> verify(enclaveStoreWriter, times(expectedStatus == 200 ? 1 : 0)).upload(any()));
    }

    @Test
    public void sessionRead_IsNotRestricted(Vertx vertx, VertxTestContext testContext) {
        fakeAuth(Role.MAINTAINER);
        when(enclaveIdentifierProvider.getAll()).thenReturn(List.of());

        send(vertx, testContext, HttpMethod.GET, "api/enclave/list", "cross-site", null, 200, () -> {});
    }

    @Test
    public void bearerTokenWrite_IsNotRestricted(Vertx vertx, VertxTestContext testContext) {
        fakeAuth(Role.ENCLAVE_REGISTRAR);
        when(enclaveIdentifierProvider.getAll()).thenReturn(List.of());

        send(vertx, testContext, HttpMethod.POST, ADD_ENCLAVE, null, null, 200,
                () -> verify(enclaveStoreWriter).upload(any()));
    }

    @Test
    public void sessionCookie_IsHardened(Vertx vertx, VertxTestContext testContext) {
        get(vertx, testContext, Endpoints.OPS_HEALTHCHECK, response -> {
            List<String> attributes = List.of(response.getHeader("Set-Cookie").split("; "));
            assertAll(
                    () -> assertTrue(attributes.get(0).startsWith("vertx-web.session=")),
                    () -> assertTrue(attributes.containsAll(List.of("HTTPOnly", "Secure", "SameSite=Lax")), attributes.toString()));
            testContext.completeNow();
        });
    }

    private void send(Vertx vertx, VertxTestContext testContext, HttpMethod method, String endpoint, String secFetchSite, String origin,
                      int expectedStatus, Verification verification) {
        HttpRequest<Buffer> request = WebClient.create(vertx).requestAbs(method, getUrlForEndpoint(endpoint));
        if (secFetchSite != null) {
            request.putHeader("Sec-Fetch-Site", secFetchSite);
        }
        if (origin != null) {
            request.putHeader("Origin", origin);
        }
        request.send().onComplete(testContext.succeeding(response -> testContext.verify(() -> {
            assertEquals(expectedStatus, response.statusCode());
            verification.run();
            testContext.completeNow();
        })));
    }

    @FunctionalInterface
    private interface Verification {
        void run() throws Exception;
    }
}
