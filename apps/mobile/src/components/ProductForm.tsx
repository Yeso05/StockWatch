import { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { Product, ProductDraft } from '../data/products';

const colors = {
  primary: '#176b53',
  ink: '#18332c',
  muted: '#64756f',
  subtle: '#96a39d',
  border: '#e4eae6',
  background: '#f5f8f6',
  white: '#ffffff',
};

interface ProductFormProps {
  product?: Product;
  submitting: boolean;
  error: string | null;
  onSubmit(draft: ProductDraft): void;
}

export function ProductForm({
  product,
  submitting,
  error,
  onSubmit,
}: ProductFormProps) {
  const [name, setName] = useState(product?.name ?? '');
  const [sku, setSku] = useState(product?.sku ?? '');
  const [description, setDescription] = useState(product?.description ?? '');
  const [location, setLocation] = useState(product?.location ?? '');
  const [unit, setUnit] = useState(product?.unit ?? 'unit');
  const [threshold, setThreshold] = useState(
    String(product?.lowStockThreshold ?? 0),
  );
  const [validationError, setValidationError] = useState<string | null>(null);

  function submit() {
    const trimmedName = name.trim();
    const trimmedUnit = unit.trim();
    const lowStockThreshold = Number(threshold);
    if (!trimmedName || !trimmedUnit) {
      setValidationError('Product name and unit are required.');
      return;
    }
    if (
      !Number.isSafeInteger(lowStockThreshold) ||
      lowStockThreshold < 0 ||
      lowStockThreshold > 2147483647
    ) {
      setValidationError('Enter a whole-number low-stock threshold of zero or more.');
      return;
    }

    setValidationError(null);
    onSubmit({
      name: trimmedName,
      sku: sku.trim() || null,
      description: description.trim() || null,
      location: location.trim() || null,
      unit: trimmedUnit,
      lowStockThreshold,
    });
  }

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.title}>
        {product ? 'Edit product' : 'Add product'}
      </Text>
      <Text style={styles.subtitle}>
        Product details are shared with your organization.
      </Text>
      <Field label="Name *" value={name} onChangeText={setName} />
      <Field label="SKU" value={sku} onChangeText={setSku} />
      <Field
        label="Description"
        value={description}
        onChangeText={setDescription}
        multiline
      />
      <Field label="Location" value={location} onChangeText={setLocation} />
      <Field label="Unit *" value={unit} onChangeText={setUnit} />
      <Field
        label="Low-stock threshold"
        value={threshold}
        onChangeText={setThreshold}
        keyboardType="number-pad"
      />
      {validationError || error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {validationError ?? error}
        </Text>
      ) : null}
      <Pressable
        accessibilityRole="button"
        disabled={submitting}
        onPress={submit}
        style={[styles.submitButton, submitting && styles.disabled]}
      >
        <Text style={styles.submitText}>
          {submitting
            ? 'Saving…'
            : product
              ? 'Save changes'
              : 'Create product'}
        </Text>
      </Pressable>
    </ScrollView>
  );
}

function Field({
  label,
  value,
  onChangeText,
  multiline = false,
  keyboardType = 'default',
}: {
  label: string;
  value: string;
  onChangeText(value: string): void;
  multiline?: boolean;
  keyboardType?: 'default' | 'number-pad';
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        keyboardType={keyboardType}
        multiline={multiline}
        onChangeText={onChangeText}
        placeholderTextColor={colors.subtle}
        style={[styles.input, multiline && styles.multiline]}
        value={value}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 22,
    paddingBottom: 44,
  },
  title: {
    color: colors.ink,
    fontSize: 28,
    fontWeight: '700',
  },
  subtitle: {
    marginTop: 6,
    marginBottom: 20,
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  field: {
    marginBottom: 14,
  },
  label: {
    marginBottom: 6,
    color: colors.ink,
    fontSize: 13,
    fontWeight: '600',
  },
  input: {
    minHeight: 48,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 11,
    backgroundColor: colors.white,
    color: colors.ink,
    fontSize: 15,
  },
  multiline: {
    minHeight: 84,
    textAlignVertical: 'top',
  },
  error: {
    marginVertical: 8,
    color: '#ad332e',
    lineHeight: 20,
  },
  submitButton: {
    minHeight: 50,
    marginTop: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: colors.primary,
  },
  submitText: {
    color: colors.white,
    fontSize: 15,
    fontWeight: '700',
  },
  disabled: {
    opacity: 0.55,
  },
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
});
